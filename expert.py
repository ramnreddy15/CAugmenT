"""
inference.py — Run the trained Pass/Fail CNN on a single image.

Usage:
    python inference.py path/to/image.jpg

Output:
    Image      : path/to/image.jpg
    One-hot    : [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]
    Label      : CoolingSystemHose
    Confidence : 99.8%
"""

import sys
import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision import transforms
from PIL import Image

# ─────────────────────────────────────────────
# CONFIG  (must match what the model was trained with)
# ─────────────────────────────────────────────
MODEL_PATH  = "pass_fail_cnn.pth"
IMG_SIZE    = 128
NUM_CLASSES = 15
DEVICE      = torch.device("cuda" if torch.cuda.is_available() else "cpu")


# ─────────────────────────────────────────────
# ONE-HOT → CUSTOM LABEL STRING
# *** EDIT THE STRINGS BELOW TO CHANGE WHAT EACH CLASS MAPS TO ***
# ─────────────────────────────────────────────
def one_hot_to_label(x) -> str:
    """
    Convert a one-hot (or logits/probabilities) tensor or list into a custom label string.

    *** EDIT THE LABELS LIST BELOW TO CHANGE THE OUTPUT STRINGS ***

    Mapping (sorted filename order within each folder):
      Index  0 → Pass_0  →  "BrokenRimBolt1"
      Index  1 → Pass_1  →  "BrokenRimBolt2"
      Index  2 → Pass_2  →  "CoolantReservoir"
      Index  3 → Pass_3  →  "GoodStep"
      Index  4 → Pass_4  →  "HousingSeal"
      Index  5 → Pass_5  →  "HydraulicFluidFiltrationSystem"
      Index  6 → Pass_6  →  "HydraulicFluidTank"
      Index  7 → Pass_7  →  "HydraulicHose"
      Index  8 → Fail_0  →  "CoolingSystemHose"
      Index  9 → Fail_1  →  "DamagedAccessLadder"
      Index 10 → Fail_2  →  "GoonInTire"
      Index 11 → Fail_3  →  "HydraulicGoon"
      Index 12 → Fail_4  →  "RustOnHydraulicComponentBracket"
      Index 13 → Fail_5  →  "StructuralDamage"
      Index 14 → Fail_6  →  "ShowsSignsUnevenWear"

    Accepts shapes:
      - (15,)     → returns a single label string
      - (N, 15)   → returns a single string if N==1, else a list of strings
    Note: If the input isn't strictly one-hot, argmax is used to pick the class.

    Args:
        x : torch.Tensor or list — one-hot or logit vector of length 15

    Returns:
        str (or list[str] for batches of N > 1)
    """
    # *** EDIT THESE STRINGS ***
    labels = [
        "BrokenRimBolt1",                   # index  0  (Pass_0)
        "BrokenRimBolt2",                   # index  1  (Pass_1)
        "CoolantReservoir",                 # index  2  (Pass_2)
        "GoodStep",                         # index  3  (Pass_3)
        "HousingSeal",                      # index  4  (Pass_4)
        "HydraulicFluidFiltrationSystem",   # index  5  (Pass_5)
        "HydraulicFluidTank",               # index  6  (Pass_6)
        "HydraulicHose",                    # index  7  (Pass_7)
        "CoolingSystemHose",                # index  8  (Fail_0)
        "DamagedAccessLadder",              # index  9  (Fail_1)
        "TireDamage",                       # index 10  (Fail_2)
        "DirtyEngineArea",                  # index 11  (Fail_3)
        "RustOnHydraulicComponentBracket",  # index 12  (Fail_4)
        "StructuralDamage",                 # index 13  (Fail_5)
        "ShowsSignsUnevenWear",             # index 14  (Fail_6)
    ]

    if isinstance(x, list):
        if len(x) == 0:
            raise ValueError("Input list is empty.")
        x = torch.tensor(x)

    if not isinstance(x, torch.Tensor):
        raise TypeError(f"Input must be a torch.Tensor or list, got {type(x)}.")

    if x.ndim == 1:
        if x.numel() != NUM_CLASSES:
            raise ValueError(f"Expected length {NUM_CLASSES}, got {x.numel()}.")
        idx = int(torch.argmax(x).item())
        return labels[idx]

    if x.ndim == 2:
        if x.shape[1] != NUM_CLASSES:
            raise ValueError(f"Expected shape (N, {NUM_CLASSES}), got {tuple(x.shape)}.")
        idxs = torch.argmax(x, dim=1).tolist()
        if len(idxs) == 1:
            return labels[int(idxs[0])]
        return [labels[int(i)] for i in idxs]

    raise ValueError(f"Expected shape ({NUM_CLASSES},) or (N, {NUM_CLASSES}), got {tuple(x.shape)}.")


# ─────────────────────────────────────────────
# MODEL ARCHITECTURE  (must match train_cnn.py exactly)
# ─────────────────────────────────────────────

class ChannelAttention(nn.Module):
    def __init__(self, channels, reduction=8):
        super().__init__()
        mid = max(channels // reduction, 4)
        self.avg_pool = nn.AdaptiveAvgPool2d(1)
        self.max_pool = nn.AdaptiveMaxPool2d(1)
        self.fc = nn.Sequential(
            nn.Flatten(),
            nn.Linear(channels, mid), nn.ReLU(),
            nn.Linear(mid, channels),
        )
        self.sigmoid = nn.Sigmoid()

    def forward(self, x):
        scale = self.sigmoid(self.fc(self.avg_pool(x)) + self.fc(self.max_pool(x)))
        return x * scale.view(x.size(0), x.size(1), 1, 1)


class SpatialAttention(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv    = nn.Conv2d(2, 1, kernel_size=7, padding=3, bias=False)
        self.sigmoid = nn.Sigmoid()

    def forward(self, x):
        avg   = x.mean(dim=1, keepdim=True)
        mx, _ = x.max(dim=1, keepdim=True)
        return x * self.sigmoid(self.conv(torch.cat([avg, mx], dim=1)))


class CBAM(nn.Module):
    def __init__(self, channels):
        super().__init__()
        self.channel = ChannelAttention(channels)
        self.spatial = SpatialAttention()

    def forward(self, x):
        return self.spatial(self.channel(x))


class ConvAttnBlock(nn.Module):
    def __init__(self, in_ch, out_ch):
        super().__init__()
        self.conv = nn.Sequential(
            nn.Conv2d(in_ch, out_ch, 3, padding=1), nn.BatchNorm2d(out_ch), nn.ReLU(),
            nn.Conv2d(out_ch, out_ch, 3, padding=1), nn.BatchNorm2d(out_ch), nn.ReLU(),
        )
        self.cbam = CBAM(out_ch)
        self.pool = nn.MaxPool2d(2)

    def forward(self, x):
        return self.pool(self.cbam(self.conv(x)))


class OverfitCNN(nn.Module):
    def __init__(self, img_size=IMG_SIZE, num_classes=NUM_CLASSES):
        super().__init__()
        self.b1 = ConvAttnBlock(3,   32)
        self.b2 = ConvAttnBlock(32,  64)
        self.b3 = ConvAttnBlock(64,  128)
        self.b4 = ConvAttnBlock(128, 256)

        with torch.no_grad():
            flat_size = self._forward_features(torch.zeros(1, 3, img_size, img_size)).shape[1]

        self.classifier = nn.Sequential(
            nn.Linear(flat_size, 512), nn.ReLU(),
            nn.Linear(512,       128), nn.ReLU(),
            nn.Linear(128, num_classes),
        )

    def _forward_features(self, x):
        return self.b4(self.b3(self.b2(self.b1(x)))).view(x.size(0), -1)

    def forward(self, x):
        return self.classifier(self._forward_features(x))


# ─────────────────────────────────────────────
# TRANSFORMS
# ─────────────────────────────────────────────
transform = transforms.Compose([
    transforms.Resize((IMG_SIZE, IMG_SIZE)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406],
                         std=[0.229, 0.224, 0.225]),
])


# ─────────────────────────────────────────────
# INFERENCE
# ─────────────────────────────────────────────
def run_inference(image_path: str):
    # Load model
    model = OverfitCNN(img_size=IMG_SIZE, num_classes=NUM_CLASSES).to(DEVICE)
    model.load_state_dict(torch.load(MODEL_PATH, map_location=DEVICE))
    model.eval()

    # Load and preprocess image
    image  = Image.open(image_path).convert("RGB")
    tensor = transform(image).unsqueeze(0).to(DEVICE)

    # Forward pass
    with torch.no_grad():
        logits    = model(tensor)                        # (1, 15)  raw logits
        probs     = F.softmax(logits, dim=1)[0]          # (15,)    probabilities
        class_idx = logits.argmax(dim=1).item()          # int      winning class
        one_hot   = F.one_hot(                           # (15,)    one-hot tensor
            torch.tensor(class_idx), num_classes=NUM_CLASSES
        )
        confidence = probs[class_idx].item()

    # Map one-hot → custom label string
    label = one_hot_to_label(one_hot)

    # Print results
    print(f"\nImage      : {image_path}")
    print(f"One-hot    : {one_hot.tolist()}")
    print(f"Label      : {label}")
    print(f"Confidence : {confidence * 100:.1f}%")

    return one_hot.tolist(), label, confidence


# ─────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────
if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python inference.py path/to/image.jpg")
        sys.exit(1)

    run_inference(sys.argv[1])