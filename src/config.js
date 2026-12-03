/**
 * ICE WOLF v1.2.0 (Build 43) — one place for every number that shapes a match.
 *
 * The original GDevelop build (game.json) mixed rule numbers into an event
 * sheet. The Three.js build keeps every tuned value here so the rules, the AI,
 * the tests and the HUD all read the same constant.
 *
 * Units are metres and seconds. The old pixel arena was 1400 x 1400 with a
 * 260 px/s walk; the world is now two 52 x 52 m halls and the walk is 5.2 m/s,
 * which keeps the same "about three seconds to cross a room" feel on a phone.
 */

export const APP = {
  name: 'ICE WOLF',
  version: '1.2.0',
  build: 43,
  productId: 'jp.signlink.IceWolf.pro',
  bundleId: 'jp.signlink.IceWolf',
};

/**
 * The world frame. Build 38 stops stacking 2F on top of 1F: the two floors are
 * two independent halls, side by side, each one 52 x 52 m, with a void (and a
 * tall ice ridge) between them. The camera follows the player's hall, and
 * nothing of the other floor is ever laid over the one being played.
 *
 * A stage declares the footprint of each hall in `stage.floors` (rectangles per
 * floor); geometry.js derives the outer walls from that footprint.
 */
export const ARENA = {
  minX: -56,
  maxX: 56,
  minZ: -28,
  maxZ: 28,
  /** The gap between the two halls, centred on x = 0. */
  wingGap: 4,
  /** Inner walls and obstacles stay below a character's eyeline (Build 38). */
  wallH: 0.9,
  /** The hall's outer wall: tall enough to read, faded by the camera when it
   *  comes between the camera and the player (DOROKEI-style occlusion). */
  outerH: 3.6,
  wallT: 0.8,
  /** The ice ridge in the gap: tall enough to hide the other hall. */
  ridgeH: 8,
  ridgeW: 3.2,
  /** A player stepping on a marked zone switches floor / warps. */
  stairRange: 1.9,
};

/** The frozen-player camera: self-centred, and how far the stick may pan it. */
export const FROZEN_CAM = {
  panX: 20,
  panZ: 18,
  speed: 13,
};

/**
 * Third-person chase camera.
 *
 * Build 39 (look pass): a wide Roblox-style orbit camera instead of a fixed
 * high angle. The player owns the yaw with a right-screen drag, the camera sits
 * at shoulder height behind them and pulls in when a wall would come between
 * them. Movement is camera-relative, so "up" always walks into the picture.
 */
export const CAMERA = {
  /** Distance from the player's chest to the camera. */
  distance: 13,
  /**
   * How close the camera may come to the body. Build 42: a wall never zooms the
   * camera in past this — it lifts the camera instead (see wallPitchMax).
   */
  minDistance: 6.2,
  /** Elevation of the camera above the pivot, in radians. */
  pitch: 0.64,
  pitchMin: 0.28,
  pitchMax: 0.95,
  /**
   * With a wall at the player's back the camera climbs until it can see over, up
   * to this pitch, instead of closing in on the body.
   */
  wallPitchMax: 1.16,
  /** The camera never leaves the rink: this far inside the hall's outer wall. */
  wallInset: 2.0,
  /** The pivot: where the camera looks, above the actor's feet. */
  lookHeight: 0.85,
  /** Drag sensitivity, radians per CSS pixel. */
  orbitSensitivity: 0.0062,
  pitchSensitivity: 0.0042,
  /** How far the camera leads the player in the direction of travel. */
  lead: 0.9,
  /** After this long without a camera drag the view eases behind the runner. */
  autoAlignMs: 1300,
  autoAlignRate: 1.5,
  /** How quickly the chase position follows (per second, exponential). */
  followRate: 9,
  /** Keep this much air between the camera and the wall it backs into. */
  collisionPad: 0.42,
  /** Height of the point a collision ray is tested at, above the floor. */
  collisionHeight: 1.2,
  /** Overhead (frozen / top) view. */
  topHeight: 25,
  topBehind: 8,
  /** A tall prop between camera and player fades to this opacity. */
  occludedOpacity: 0.26,
  /** Within this distance of a tall prop the camera rises a little. */
  liftRange: 7,
  lift: 2.2,
};

/** The look controls (right-hand drag + left-hand stick). */
export const CONTROLS = {
  /** Below this fraction of the stick radius the thumb is resting, not moving. */
  deadZone: 0.16,
  /** Distance (px) the knob travels from the centre to full speed. */
  stickRadius: 48,
  /** A drag must move this many px before it counts as a camera look. */
  lookSlop: 3,
};

/** Player / actor. */
export const ACTOR = {
  radius: 0.38,
  speed: 5.2,
  height: 1.15,
  turnLerp: 12,
  bob: 0.09,
};

/** Wolf rules. */
export const WOLF = {
  /** Wolf Mode (werewolf only: visible horns, freezing touch) lasts this long. */
  modeSeconds: 5,
  cooldownSeconds: 5,
  /**
   * Contact distance that freezes a human. Build 38: contact alone freezes —
   * for the master wolf always, for a werewolf while it is transformed. The
   * range is a hair over the old one so a visible touch never fails to register.
   */
  freezeRange: 0.95,
  /** The master wolf can turn one frozen human into wolf-role ice. */
  infectRange: 2.9,
  maxWolves: 3,
};

export const RESCUE = {
  range: 2.25,
  seconds: 1.2,
  /** Frozen humans cannot be rescued by another frozen human. */
  cooldownSeconds: 0.25,
};

export const SWITCH = {
  range: 1.75,
  holdSeconds: 1.6,
  /** Candidate spots per stage; N of them carry a switch. */
  spots: 13,
  gateDistance: 5.5,
};

export const PAD = {
  speedMultiplier: 1.45,
  speedSeconds: 2.5,
  warpCooldown: 5,
  radius: 1.35,
  /** A stair zone must be this far from every warp mouth (Build 38). */
  stairWarpDistance: 12,
};

export const MATCH = {
  minSeconds: 60,
  maxSeconds: 300,
  defaultSeconds: 210,
  durations: [60, 120, 180, 300],
  countdownSeconds: 3,
  briefingSeconds: 4.5,
  defaultPlayers: 7,
  maxPlayers: 10,
  freePlayers: 9,
  defaultWolves: 1,
  switchCounts: [3, 5, 7, 10],
  correctCounts: [3, 5],
  defaultSwitches: 5,
  defaultCorrect: 3,
  /** Match-clock window opening (seconds since kickoff). */
  freezeGraceSeconds: 3,
};

/** Stage gimmick rhythms (all read from the host's match clock). */
export const GIMMICK = {
  /** The aquarium's creatures cross the view at random beats. */
  aquarium: {
    mantaPeriod: 27,
    mantaLength: 3,
    currentPower: 1.35,
    /** Build 41: a whole school of big fish darkens the camera for a while. */
    schoolPeriod: 22,
    schoolLength: 4.5,
  },
  /** The park: the parade, the ferris wheel ride and the coaster dash. */
  park: {
    period: 16,
    length: 5,
    speed: 1.35,
    rideSeconds: 5,
    coasterSeconds: 2.4,
    /** How high the wheel carries its rider, in metres. */
    rideLift: 4.6,
  },
  lodge: {
    period: 29,
    length: 5,
    slide: 0.82,
    /** Build 41: the whiteout. A warning first, then seconds of no sight. */
    whiteoutPeriod: 26,
    whiteoutWarn: 3,
    whiteoutLength: 4.5,
  },
  school: { period: 26, chime: 2.5, shut: 5 },
  /**
   * Build 41: the ship's journey is the gimmick — flying is fast, space is
   * slow, back at Earth the ice is normal again.
   */
  space: {
    period: 30,
    flight: 11,
    space: 12,
    fast: 1.28,
    slow: 0.58,
    cells: 6,
    cellRadius: 1.7,
  },
};

/** Build 41: the classic rink keeps a little of the last stride (ice inertia). */
export const ICE = {
  /** How quickly the skates bite when the stick is pushed (per second). */
  accel: 8.5,
  /** How slowly a body that stops pushing drifts to a halt (per second). */
  glide: 1.55,
  /** Never faster than this factor of the walk. */
  cap: 1.14,
};

/** Build 41: every match lays its objectives out fresh under these distances. */
export const PLACE = {
  /** A zone or switch keeps this much clear ice around it. */
  wallClear: 1.2,
  /** A gate stands this far inside the hall wall. */
  gateInset: 1.6,
  gateGate: 12,
  gateOther: 6,
  stairWarp: 12,
  stairStair: 10,
  warpWarp: 12,
  switchSwitch: 5,
  switchZone: 4,
  switchGate: 2.5,
};

export const ONLINE = {
  channelPrefix: 'realtime:ice-wolf-room-',
  codeLength: 6,
  inputHz: 10,
  snapshotHz: 5,
  // Build 43: a guest's stick is only good for this long. Past it the host
  // stands the body still instead of walking it off the ice with a finger that
  // is no longer there.
  inputTimeoutMs: 1500,
  heartbeatMs: 25000,
  presenceTimeoutMs: 30000,
  hostTimeoutSeconds: 12,
  maxPlayers: 10,
  stampCooldownMs: 2000,
  stampBudget: 30,
  /** Snapshot jump larger than this is a teleport, not movement. */
  teleport: 8,
};

export const STORAGE = {
  language: 'iceWolfLanguage',
  /** Set only when the player picks a language in the settings sheet. */
  languageChosen: 'iceWolfLanguageChosen',
  settings: 'iceWolfSettingsV2',
  record: 'iceWolfRecord',
  pro: 'iceWolfProOwned',
  onlineConfig: 'iceWolfOnlineConfigV1',
  playerName: 'iceWolfPlayerName',
  /** Build 38 replays the (new) opening once per install, so this key is new. */
  opening: 'iceWolfOpeningSeenV2',
};

export const DEFAULT_SETTINGS = {
  language: null,
  role: 'random',
  duration: MATCH.defaultSeconds,
  players: MATCH.defaultPlayers,
  wolves: MATCH.defaultWolves,
  switches: MATCH.defaultSwitches,
  correct: MATCH.defaultCorrect,
  escape: true,
  trap: 'auto',
  sound: true,
  bgm: true,
  vibration: true,
  textSize: 'standard',
  camera: 'normal',
  controls: 'stick',
  stage: 'classic',
};

export const LANGUAGES = [
  'ja',
  'en',
  'zh-Hans',
  'zh-Hant',
  'ko',
  'es',
  'fr',
  'de',
  'pt',
  'it',
  'hi',
  'id',
];

export const TEXT_SIZES = { standard: 1, large: 1.18, xlarge: 1.36 };
