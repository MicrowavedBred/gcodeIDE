import {
  resolveProfile,
  type Flavor,
  type MachineVariant,
  type ResolvedMachineProfile,
  type UserPreferences,
} from '../types';
import { millCodeGroups, PROFILE_METADATA as metadata } from './common';

/**
 * Makino horizontal machining centers run a Fanuc-derived dialect with
 * vendor M-codes for the rotary table clamp, through-spindle coolant and
 * rigid tapping. The dialect data mirrors the Fanuc mill flavor; the
 * differences are the machine M-code registry, horizontal orientation and
 * the B rotary axis recorded on the variant.
 */
export const makinoMillFlavor: Flavor = {
  id: 'makino-mill',
  name: 'Makino Mill',
  vendor: 'Makino',
  source: 'builtin',
  machineType: 'mill',
  dialect: {
    nativeUnits: 'mm',
    allowUnitSwitch: true,
    workOffsets: ['G54', 'G55', 'G56', 'G57', 'G58', 'G59', 'G54.1'],
    toolLengthComp: {
      enabled: true,
      register: 'H',
      requiredWithToolChange: true,
    },
    cutterComp: {
      enabled: true,
      activate: ['G41', 'G42'],
      cancel: 'G40',
      requiresD: false,
    },
    arcCentering: 'IJ',
    planeSelect: true,
    cannedCycles: ['G73', 'G81', 'G83', 'G84'],
    subprograms: {
      enabled: true,
      call: 'M98',
      end: 'M99',
      maxDepth: 8,
    },
    macroSupport: 'basic',
    macros: {
      enabled: true,
      ifGoto: true,
      alarmVariable: '#3000',
      maxIterations: 10000,
    },
    toolChange: { code: 'M06', requiresT: true },
    spindle: { rpmRange: [0, 10000], cssSupported: false },
    feedMode: 'G94',
    programEnd: 'M30',
    home: { code: 'G28', requiresIntermediate: false },
    codeGroups: millCodeGroups(),
  },
  capabilities: {
    supportsCutterComp: true,
    supportsToolLengthComp: true,
    supportsCannedCycles: true,
    supportsSubprograms: true,
    supportsMacros: true,
    supportsRigidTapping: true,
    maxAxes: 4,
  },
  rules: {},
  display: {
    machineView: 'mill3axis',
    stockShape: 'rectangular',
    defaultStock: null,
  },
  customMCodes: {
    M10: {
      code: 'M10',
      description: 'Clamp rotary (B/4th) axis',
      category: 'clamp',
      affectsSimulation: false,
    },
    M11: {
      code: 'M11',
      description: 'Unclamp rotary (B/4th) axis',
      category: 'clamp',
      affectsSimulation: false,
    },
    M26: {
      code: 'M26',
      description: 'Through-spindle coolant on',
      category: 'coolant',
      affectsSimulation: false,
    },
    M135: {
      code: 'M135',
      description: 'Rigid tapping mode on',
      category: 'other',
      affectsSimulation: false,
    },
  },
  systemVariables: {
    '#3700': {
      number: '#3700',
      description: 'Current tool number (simulation assumption)',
      value: 1,
      configurable: true,
    },
  },
  variants: [],
  metadata,
};

export const makinoUnspecifiedVariant: MachineVariant = {
  id: 'makino-unspecified',
  flavorId: makinoMillFlavor.id,
  name: 'Unspecified',
  isUnspecified: true,
  geometry: {
    travels: null,
    rotaryAxes: {
      b: {
        center: [0, 0, 0],
        axis: 'y',
        range: [-360, 360],
      },
    },
  },
  orientation: 'horizontal',
  units: 'inherit',
  metadata,
};

makinoMillFlavor.variants = [makinoUnspecifiedVariant];

export function makinoProfile(
  variantId: string = makinoUnspecifiedVariant.id,
  preferences: UserPreferences = {
    defaultUnits: 'mm',
    defaultVariantByFlavor: { [makinoMillFlavor.id]: makinoUnspecifiedVariant.id },
  },
): ResolvedMachineProfile {
  const variant =
    makinoMillFlavor.variants.find((candidate) => candidate.id === variantId) ??
    makinoUnspecifiedVariant;
  return resolveProfile(makinoMillFlavor, variant, preferences);
}
