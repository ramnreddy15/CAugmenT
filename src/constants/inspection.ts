import { MachineFamily } from '@/types/inspection';

export const MACHINE_FAMILIES: MachineFamily[] = [
  // Standard machine families
  { id: 'articulated-trucks', label: 'Articulated Trucks', category: 'standard', apiPart: 'articulated_truck', manualHint: 'GC' },
  { id: 'backhoe-loaders', label: 'Backhoe Loaders', category: 'standard', apiPart: 'backhoe_loader', manualHint: 'GC' },
  { id: 'electric-oht', label: 'Electric Off-Highway Trucks', category: 'standard', apiPart: 'electric_off_highway_truck', manualHint: 'GC' },
  { id: 'electric-rope-shovels', label: 'Electric Rope Shovels', category: 'standard', apiPart: 'electric_rope_shovel', manualHint: 'GC' },
  { id: 'hydraulic-excavators', label: 'Hydraulic Excavators', category: 'standard', apiPart: 'hydraulic_excavator', manualHint: 'GC' },
  { id: 'hydraulic-mining-shovels', label: 'Hydraulic Mining Shovels', category: 'standard', apiPart: 'hydraulic_mining_shovel', manualHint: 'GC' },
  { id: 'motor-graders', label: 'Motor Graders', category: 'standard', apiPart: 'motor_grader', manualHint: 'GC' },
  { id: 'material-handlers', label: 'Material Handlers', category: 'standard', apiPart: 'material_handler', manualHint: 'GC' },
  { id: 'off-highway-trucks', label: 'Off-Highway Trucks', category: 'standard', apiPart: 'off_highway_truck', manualHint: 'GC' },
  { id: 'skid-steer-loaders', label: 'Skid Steer Loaders', category: 'standard', apiPart: 'skid_steer_loader', manualHint: 'GC' },
  { id: 'telehandlers', label: 'Telehandlers', category: 'standard', apiPart: 'telehandler', manualHint: 'GC' },
  { id: 'track-type-tractors', label: 'Track Type Tractors', category: 'standard', apiPart: 'track_type_tractor', manualHint: 'GC' },
  { id: 'wheeled-dozers', label: 'Wheeled Dozers', category: 'standard', apiPart: 'wheeled_dozer', manualHint: 'GC' },
  { id: 'wheeled-excavators', label: 'Wheeled Excavators', category: 'standard', apiPart: 'wheeled_excavator', manualHint: 'GC' },
  { id: 'wheel-loaders', label: 'Wheel Loaders', category: 'standard', apiPart: 'wheel_loader', manualHint: 'GC' },
  { id: 'wheel-tractor-scrapers', label: 'Wheel Tractor Scrapers', category: 'standard', apiPart: 'wheel_tractor_scraper', manualHint: 'GC' },

  // Application-specific
  { id: 'coal-dozer', label: 'Coal Dozer', category: 'application', apiPart: 'coal_dozer', manualHint: 'GC' },
  { id: 'coal-wheeled-dozer', label: 'Coal Wheeled Dozer', category: 'application', apiPart: 'coal_wheeled_dozer', manualHint: 'GC' },
  { id: 'coal-scrapers', label: 'Coal Scrapers', category: 'application', apiPart: 'coal_scraper', manualHint: 'GC' },
  { id: 'underground-articulated-trucks', label: 'Underground Articulated Trucks', category: 'application', apiPart: 'underground_articulated_truck', manualHint: 'GC' },
  { id: 'underground-lhd', label: 'Underground LHD', category: 'application', apiPart: 'underground_lhd', manualHint: 'GC' },
  { id: 'waste-compactors', label: 'Waste Compactors', category: 'application', apiPart: 'waste_compactor', manualHint: 'GC' },
  { id: 'waste-dozers', label: 'Waste Dozers', category: 'application', apiPart: 'waste_dozer', manualHint: 'GC' },
  { id: 'forestry-wheel-loaders', label: 'Forestry Wheel Loaders', category: 'application', apiPart: 'forestry_wheel_loader', manualHint: 'GC' },
];

export const AI_LOADING_STEPS: string[] = [
  'Analyzing structural integrity...',
  'Cross-referencing Cat standard DB...',
  'Validating maintenance risk profile...',
];
