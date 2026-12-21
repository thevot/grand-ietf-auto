export const GAME_CONFIG = {
  /** Fixed simulation timestep (60 Hz) */
  FIXED_DT_MS: 1000 / 60,
  MAX_FRAME_DELTA_MS: 50,

  /** Conversion from Matter speed units to arcade km/h readout */
  SPEED_TO_KMH: 14,

  /** On-foot tuning */
  FOOT_SPEED: 3.3,
  ENTER_VEHICLE_RADIUS: 68,
  INTERACT_RADIUS: 82,

  /** Drift scoring thresholds */
  DRIFT_MIN_LATERAL_SPEED: 1.35,
  DRIFT_MIN_FORWARD_SPEED: 2.0,
  DRIFT_POINTS_PER_SECOND: 180,
  DRIFT_MIN_COMMIT_POINTS: 35,

  /** Stunt ramp tuning */
  RAMP_MIN_LAUNCH_SPEED: 3.6,
  GRAVITY_Z: 0.34,
  PIXELS_PER_METER: 24,

  /** Camera juice */
  CAMERA_ZOOM_FOOT: 1.3,
  CAMERA_ZOOM_DRIVE_MIN: 0.86,
  CAMERA_ZOOM_DRIVE_MAX: 1.14,
  CAMERA_LOOKAHEAD_FACTOR: 19,
  CAMERA_LERP: 0.1,
  CAMERA_ZOOM_LERP: 0.06,

  /** Expanded RFC City dimensions (12 blocks, 8 rich districts/biomes) */
  WORLD_WIDTH: 5200,
  WORLD_HEIGHT: 3900,
  ROAD_WIDTH: 140,
  LANE_OFFSET: 34,

  /** Entity pooling budgets for locked 60–200 FPS */
  MAX_TRAFFIC_VEHICLES: 22,
  MAX_PEDESTRIANS: 40,
  MAX_PIGEONS: 16,
  MAX_SKID_DECALS: 300,
  TRAFFIC_LIGHT_CYCLE_MS: 6500,
  TRAFFIC_STUCK_REROUTE_MS: 6500,

  /** Save storage key */
  SAVE_STORAGE_KEY: 'grand-ietf-auto:save:v1',
} as const;
