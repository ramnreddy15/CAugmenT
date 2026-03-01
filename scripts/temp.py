from ultralytics import YOLO

# Load a pre-trained segmentation model
model = YOLO('yolov8n-seg.pt')

# Export the model to TFLite format
model.export(format='tflite')
