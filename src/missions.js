// The booth and the public page both read this list.
// To add a mission, append an object here and, if it needs a new
// interaction, handle its id in public/js/stage.js.
// Camera missions must decide locally and must not post frames.

export const CAMERA_PROMISE =
  "Camera missions judge the picture in the visitor's browser. The booth never receives video.";

export const MISSIONS = [
  {
    id: 'dancing-censor',
    label: 'Dancing censor',
    summary:
      'Black censor bars sit on the visitor\'s camera until they move enough to clear them. The page holds until the bars give up.',
    fields: [
      {
        key: 'motionGoal',
        label: 'Motion needed',
        type: 'number',
        min: 30,
        max: 200,
        default: 80,
        hint: 'Higher asks for more dancing.',
      },
    ],
    publicHint() {
      return 'Censor bars sit on the camera. Keep moving until they clear. The picture stays in this browser and is not uploaded.';
    },
  },
  {
    id: 'funny-pose',
    label: 'Funny pose',
    summary:
      'The visitor holds a silly pose. The page checks it on-device from the camera and never uploads a frame.',
    fields: [
      {
        key: 'pose',
        label: 'Pose',
        type: 'select',
        default: 'hands-up',
        options: [
          { value: 'hands-up', label: 'Both hands up' },
          { value: 'peekaboo', label: 'Hands over face' },
        ],
      },
      {
        key: 'holdSeconds',
        label: 'Seconds to hold',
        type: 'number',
        min: 1,
        max: 8,
        default: 2,
      },
    ],
    publicHint(config) {
      const seconds = Number(config.holdSeconds) || 2;
      if (config.pose === 'peekaboo') {
        return `Cover your face with both hands and hold still for ${seconds} seconds. The picture stays in this browser and is not uploaded.`;
      }
      return `Put both hands up and hold the pose for ${seconds} seconds. The picture stays in this browser and is not uploaded.`;
    },
  },
  {
    id: 'type-phrase',
    label: 'Type a phrase',
    summary: 'The visitor types a line exactly. The booth checks the text on the server.',
    fields: [
      {
        key: 'phrase',
        label: 'Line they must type',
        type: 'text',
        default: 'the curtain is a suggestion',
        maxLength: 160,
      },
    ],
    publicHint() {
      return 'Type this line exactly, including spaces.';
    },
  },
  {
    id: 'moving-target',
    label: 'Moving target',
    summary: 'The visitor has to catch a moth that keeps slipping away. The booth counts the catches.',
    fields: [
      {
        key: 'hits',
        label: 'Catches required',
        type: 'number',
        min: 1,
        max: 20,
        default: 5,
      },
    ],
    publicHint(config) {
      const hits = Number(config.hits) || 5;
      return `Catch the moth ${hits} ${hits === 1 ? 'time' : 'times'}. It does not like being approached.`;
    },
  },
];

const byId = new Map(MISSIONS.map((mission) => [mission.id, mission]));

export function missionById(id) {
  return byId.get(id) || null;
}

export function readConfig(mission, body) {
  const config = {};
  for (const field of mission.fields) {
    const raw = body[`config_${field.key}`];
    if (field.type === 'number') {
      let n = Number(raw);
      if (!Number.isFinite(n)) n = field.default;
      n = Math.round(n);
      if (n < field.min) n = field.min;
      if (n > field.max) n = field.max;
      config[field.key] = n;
    } else if (field.type === 'select') {
      const ok = field.options.some((option) => option.value === raw);
      config[field.key] = ok ? raw : field.default;
    } else {
      let text = String(raw ?? '').replace(/\s+/g, ' ').trim();
      if (!text) text = String(field.default);
      config[field.key] = text.slice(0, field.maxLength || 160);
    }
  }
  return config;
}

export function defaultConfig(mission) {
  return readConfig(mission, {});
}
