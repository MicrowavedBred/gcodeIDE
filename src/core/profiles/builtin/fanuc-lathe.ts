import {
  resolveProfile,
  type Flavor,
  type MachineVariant,
  type ResolvedMachineProfile,
  type UserPreferences,
} from '../types';
import { latheCodeGroups, PROFILE_METADATA as metadata } from './common';

export const fanucLatheFlavor: Flavor = {
  id: 'fanuc-lathe',
  name: 'Fanuc Lathe',
  vendor: 'Fanuc',
  source: 'builtin',
  machineType: 'lathe',
  dialect: {
    nativeUnits: 'mm',
    allowUnitSwitch: true,
    workOffsets: ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'],
    toolLengthComp: {
      enabled: false,
      register: 'H',
      requiredWithToolChange: false,
    },
    cutterComp: {
      enabled: true,
      activate: ['G41', 'G42'],
      cancel: 'G40',
      requiresD: false,
    },
    arcCentering: 'IJ',
    planeSelect: false,
    cannedCycles: ['G70', 'G71', 'G72', 'G73', 'G74', 'G75', 'G76', 'G81', 'G84'],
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
    toolChange: { code: 'M06', requiresT: false },
    spindle: { rpmRange: [0, 4000], cssSupported: true },
    feedMode: 'G94',
    programEnd: 'M30',
    home: { code: 'G28', requiresIntermediate: false },
    codeGroups: latheCodeGroups(),
  },
  capabilities: {
    supportsCutterComp: true,
    supportsToolLengthComp: false,
    supportsCannedCycles: true,
    supportsSubprograms: true,
    supportsMacros: true,
    supportsRigidTapping: false,
    maxAxes: 2,
  },
  rules: {},
  display: {
    machineView: 'lathe2d',
    stockShape: 'cylindrical',
    defaultStock: null,
  },
  customMCodes: {},
  systemVariables: {},
  variants: [],
  metadata,
};

export const fanucLatheUnspecifiedVariant: MachineVariant = {
  id: 'fanuc-lathe-unspecified',
  flavorId: fanucLatheFlavor.id,
  name: 'Unspecified',
  isUnspecified: true,
  geometry: { travels: null },
  orientation: 'horizontal',
  units: 'inherit',
  metadata,
};

fanucLatheFlavor.variants = [fanucLatheUnspecifiedVariant];

export function fanucLatheProfile(
  variantId: string = fanucLatheUnspecifiedVariant.id,
  preferences: UserPreferences = {
    defaultUnits: 'mm',
    defaultVariantByFlavor: {
      [fanucLatheFlavor.id]: fanucLatheUnspecifiedVariant.id,
    },
  },
): ResolvedMachineProfile {
  const variant =
    fanucLatheFlavor.variants.find((candidate) => candidate.id === variantId) ??
    fanucLatheUnspecifiedVariant;
  return resolveProfile(fanucLatheFlavor, variant, preferences);
}
