import {
  resolveProfile,
  type Flavor,
  type MachineVariant,
  type ResolvedMachineProfile,
  type UserPreferences,
} from '../types';
import { latheCodeGroups, PROFILE_METADATA as metadata } from './common';

/**
 * Haas lathe dialect data mirrors the Fanuc lathe flavor (diameter
 * programming, U/W, G96/G97 CSS and G70–G76 recognition). Haas programs
 * commonly use the one-line G71 form (`G71 P… Q… D… U… W… I… K…`), which
 * the modal engine accepts alongside Fanuc's two-line form.
 */
export const haasLatheFlavor: Flavor = {
  id: 'haas-lathe',
  name: 'Haas Lathe',
  vendor: 'Haas',
  source: 'builtin',
  machineType: 'lathe',
  dialect: {
    nativeUnits: 'inch',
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
    codeGroups: {
      ...latheCodeGroups(),
      // Haas lathe no-ops in safety lines: look-ahead stop and comp on/off.
      G103: 'none',
      G14: 'none',
      G15: 'none',
    },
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

export const haasLatheUnspecifiedVariant: MachineVariant = {
  id: 'haas-lathe-unspecified',
  flavorId: haasLatheFlavor.id,
  name: 'Unspecified',
  isUnspecified: true,
  geometry: { travels: null },
  orientation: 'horizontal',
  units: 'inherit',
  metadata,
};

haasLatheFlavor.variants = [haasLatheUnspecifiedVariant];

export function haasLatheProfile(
  variantId: string = haasLatheUnspecifiedVariant.id,
  preferences: UserPreferences = {
    defaultUnits: 'mm',
    defaultVariantByFlavor: {
      [haasLatheFlavor.id]: haasLatheUnspecifiedVariant.id,
    },
  },
): ResolvedMachineProfile {
  const variant =
    haasLatheFlavor.variants.find((candidate) => candidate.id === variantId) ??
    haasLatheUnspecifiedVariant;
  return resolveProfile(haasLatheFlavor, variant, preferences);
}
