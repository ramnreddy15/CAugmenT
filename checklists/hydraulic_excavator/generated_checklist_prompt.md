<!-- part: hydraulic_excavator -->
<!-- source_manual: EN_GC_HEX_Safety & Maint. Inspection.pdf -->
<!-- generator_model: gpt-4o-mini -->

# Hydraulic Excavator Inspection Prompt

## Goal
Analyze one machine image and determine the closest checklist item, then judge PASS/FAIL/UNKNOWN.

## Checklist Entries (Use These Exact Items)
- [n/a] (FROM THE GROUND) Bucket, GET :: Excessive Wear or damage, cracks
- [n/a] (FROM THE GROUND) Bucket cylinder & linkage :: Excessive wear, damage, leaks, lubricate
- [n/a] (FROM THE GROUND) Stick, cylinder :: Wear, damage, leaks, lubricate
- [n/a] (FROM THE GROUND) Boom, cylinders :: Wear, damage, leaks, lubricate
- [n/a] (FROM THE GROUND) Underneath of machine :: Final drive leaks, swing drive leaks, damage
- [n/a] (FROM THE GROUND) Carbody :: Cracks, damage
- [n/a] (FROM THE GROUND) Undercarriage :: Wear, damage, tension
- [n/a] (FROM THE GROUND) Steps & handholds :: Condition & cleanliness
- [n/a] (FROM THE GROUND) Batteries & hold downs :: Cleanliness, loose bolts & nuts
- [n/a] (FROM THE GROUND) Windshield wipers & washers :: Wear, damage, fluid level
- [n/a] (FROM THE GROUND) Fire extinguisher :: Charge, damage
- [n/a] (FROM THE GROUND) Engine coolant :: Fluid level
- [n/a] (FROM THE GROUND) Primary/secondary fuel filters :: Leaks, drain water separator
- [n/a] (FROM THE GROUND) Air filter :: Restriction indicator
- [n/a] (FROM THE GROUND) Hydraulic oil tank :: Fluid level, damage, leaks
- [n/a] (FROM THE GROUND) Hydraulic pilot oil filter :: Leaks
- [n/a] (FROM THE GROUND) Radiator :: Fin blockage, leaks
- [n/a] (FROM THE GROUND) Hydraulic oil cooler :: Fin blockage, leaks
- [n/a] (FROM THE GROUND) AC condenser :: Fin blockage, leaks
- [n/a] (FROM THE GROUND) Lights :: Damage
- [n/a] (FROM THE GROUND) Mirrors :: Damage, proper adjustment, cleanliness
- [n/a] (FROM THE GROUND) Engine oil filter :: Leaks
- [n/a] (FROM THE GROUND) Hydraulic oil filters :: Leaks
- [n/a] (FROM THE GROUND) Overall machine :: Loose or missing nuts & bolts, loose guards, cleanliness
- [n/a] (ENGINE COMPARTMENT) Engine oil :: Fluid level
- [n/a] (ENGINE COMPARTMENT) Swing gear oil :: Fluid level, leaks
- [n/a] (ENGINE COMPARTMENT) Fuel tank :: Fuel level, damage, leaks
- [n/a] (ENGINE COMPARTMENT) Diesel exhaust fluid (DEF) tank :: Fluid level, check for debris buildup (if equipped)
- [n/a] (ENGINE COMPARTMENT) All hoses :: Cracks, wear spots, leaks
- [n/a] (ENGINE COMPARTMENT) All belts :: Tightness, wear, cracks
- [n/a] (ENGINE COMPARTMENT) Overall engine compartment :: Trash or dirt buildup, leaks
- [n/a] (INSIDE THE CAB) Seat :: Adjustment, able to reach pedals
- [n/a] (INSIDE THE CAB) Seat belt & mounting :: Damage, wear, adjustment, installed date, age (install by date)
- [n/a] (INSIDE THE CAB) Horn, travel alarm, lights :: Make sure that the horn, the travel alarm (if equipped), and all other warning devices are working properly.
- [n/a] (INSIDE THE CAB) Indicators :: Proper function
- [n/a] (INSIDE THE CAB) Monitor panel :: Proper function
- [n/a] (INSIDE THE CAB) Switches :: Proper function
- [n/a] (INSIDE THE CAB) Travel controls :: Correct operation
- [n/a] (INSIDE THE CAB) Heating system :: Proper function
- [n/a] (INSIDE THE CAB) ROPS :: Damage, loose mounting bolts
- [n/a] (INSIDE THE CAB) Cooling system :: Proper function
- [n/a] (INSIDE THE CAB) Overall cab interior :: Cleanliness

## Evaluation Rules
1. First, provide a detailed visual description and scrutinize every visible region.
2. Select exactly one closest checklist item from the list above.
3. Evaluate PASS/FAIL/UNKNOWN based on the matched checklist definition only.
4. Be conservative: if uncertain or visibility is incomplete, choose UNKNOWN instead of PASS.
5. Any clear safety-critical defect should lead to FAIL.
6. Fill out checklist items in depth for all relevant visible components (not only one line item).

## Required Output (JSON only)
{
  "detailed_description": "string",
  "checklist_code": "string",
  "checklist_item": "string",
  "checklist_definition": "string",
  "status": "PASS|FAIL|UNKNOWN",
  "score": 0,
  "confidence": 0.0,
  "reason": "string",
  "inspector_directions": "string",
  "checklist_fillout": [
    {
      "checklist_code": "string",
      "checklist_item": "string",
      "checklist_definition": "string",
      "observed_evidence": "string",
      "status": "PASS|FAIL|UNKNOWN",
      "score": 0,
      "confidence": 0.0,
      "reason": "string",
      "recommended_action": "string"
    }
  ]
}
