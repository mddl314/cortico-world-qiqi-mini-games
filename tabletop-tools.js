import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const string = { type: 'string' };
const integer = { type: 'integer' };
const point = { type: 'object', properties: { x: integer, y: integer }, required: ['x', 'y'], additionalProperties: false };
const rectangle = {
  type: 'object', properties: { x: integer, y: integer, width: integer, height: integer },
  required: ['x', 'y', 'width', 'height'], additionalProperties: false,
};
const actor = {
  type: 'object',
  properties: { name: string, role: { type: 'string', enum: ['player', 'npc', 'monster'] }, attributes: { type: 'object' } },
  required: ['name', 'role'], additionalProperties: false,
};
const meter = { type: ['object', 'null'], properties: { current: integer, max: integer }, additionalProperties: false };

const boardTool = {
  name: 'mini_game_tabletop_state',
  description: '查看跑团身份、地图、棋子和版本号。overview 默认概览；board 查地形；actor 用 actorId 查数值；gm 读取当前地图的私有城主帷幕。坐标从 0 起。',
  parameters: {
    type: 'object', properties: { view: { type: 'string', enum: ['overview', 'board', 'actor', 'gm'] }, actorId: string, region: rectangle },
    additionalProperties: false,
  },
  tags: ['read', 'snapshot'],
};
const rulesTool = {
  name: 'mini_game_tabletop_rules',
  description: '读跑团资料。bot 是行动参数（默认），skill 是布团步骤，setup 是导入格式，starter 是第四版入门速查。',
  parameters: { type: 'object', properties: { part: { type: 'string', enum: ['bot', 'skill', 'setup', 'starter'] } }, additionalProperties: false },
  tags: ['read'],
};
const actTool = {
  name: 'mini_game_tabletop_act',
  description: '用最新 revision 执行一次跑团操作。参数见 mini_game_tabletop_rules。GM 可布置棋盘与角色，玩家仅能控制自己角色和掷骰。',
  parameters: {
    type: 'object', properties: { revision: { type: 'integer', minimum: 0 }, action: {
      type: 'object', properties: {
        type: { type: 'string', enum: [
          'createMap', 'importMap', 'saveGmScreen', 'switchMap', 'renameMap', 'reorderMap', 'cloneMap', 'resize', 'paint', 'move',
          'saveActor', 'importActors', 'updateActorStats', 'random',
        ] },
        id: string, name: string, kind: { type: 'string', enum: ['route', 'temporary', 'backup', 'dice', 'coin', 'rps'] },
        map: { type: 'object' }, activate: { type: 'boolean' },
        gmScreen: { type: 'object', properties: { scene: string, branches: string, reminders: string }, additionalProperties: false },
        direction: { type: 'integer', enum: [-1, 1] }, width: integer, height: integer,
        terrain: { type: 'string', enum: ['plain', 'grass', 'forest', 'water', 'rock', 'sand', 'road', 'wall', 'swamp', 'snow'] },
        cells: { type: 'array', items: point },
        position: { ...point, type: ['object', 'null'] },
        actor, actors: { type: 'array', items: actor },
        meters: { type: 'object', properties: { hp: meter, mp: meter }, additionalProperties: false },
        modifiers: { type: 'array', items: integer },
        sides: integer, count: integer, modifier: integer, move: { type: 'string', enum: ['石头', '剪刀', '布'] },
      }, required: ['type'], additionalProperties: false,
    } }, required: ['revision', 'action'], additionalProperties: false,
  },
  tags: ['act'],
};

const guideFiles = { skill: 'SKILL.md', setup: 'references/setup-contract.md', bot: 'references/bot-tools.md' };

export function readStarterGuide() {
  return readFile(new URL('./starter/quickstart.md', import.meta.url), 'utf8');
}

export const tabletopToolDescribes = [
  { ...boardTool, summary: { zh: '读跑团棋盘和角色', en: 'Read tabletop maps and characters' } },
  { ...rulesTool, summary: { zh: '读内置布团技能', en: 'Read the bundled tabletop skill' } },
  { ...actTool, summary: { zh: '在跑团里操作', en: 'Take a tabletop action' } },
];

function describeActor(actor, campaign) {
  const controlled = campaign.role === 'gm'
    || (campaign.phase === 'active' && campaign.role === 'player' && actor.role === 'player' && actor.ownerId === campaign.memberId);
  return { id: actor.id, name: actor.name, role: actor.role, position: actor.position, meters: actor.meters, controlled };
}

function overview(state) {
  const { phase, role, memberId } = state.campaign;
  return {
    revision: state.revision,
    campaign: { phase, role, memberId },
    map: state.mapId ? { id: state.mapId, width: state.width, height: state.height } : null,
    maps: state.maps,
    actors: state.actors.map(actor => describeActor(actor, state.campaign)),
    recentRolls: state.rolls.slice(0, 3),
  };
}

function boardRegion(state, region) {
  if (!state.mapId) throw new Error('本地 Bot 尚未入席，当前看不到棋盘。');
  const area = region ?? { x: 0, y: 0, width: state.width, height: state.height };
  const { x, y, width, height } = area;
  if (![x, y, width, height].every(Number.isInteger) || x < 0 || y < 0 || width < 1 || height < 1
    || x + width > state.width || y + height > state.height) throw new Error('请指定棋盘内的有效区域。');
  const terrain = Object.fromEntries(Object.entries(state.terrain).filter(([key]) => {
    const [column, row] = key.split(',').map(Number);
    return column >= x && column < x + width && row >= y && row < y + height;
  }));
  return { region: area, defaultTerrain: 'plain', terrain };
}

function readView(state, { view = 'overview', actorId, region } = {}) {
  if (view === 'overview') return overview(state);
  if (view === 'board') return { ...overview(state), ...boardRegion(state, region) };
  if (view === 'gm') {
    if (!Object.hasOwn(state, 'gmScreen')) throw new Error('城主帷幕仅供已登记的 GM 查看。');
    return { revision: state.revision, mapId: state.mapId, gmScreen: state.gmScreen };
  }
  if (view === 'actor') {
    const actor = state.actors.find(record => record.id === actorId);
    if (!actor) throw new Error('当前身份的棋盘上找不到这个角色。');
    return { revision: state.revision, actor: { ...describeActor(actor, state.campaign), attributes: actor.attributes } };
  }
  throw new Error('未知的跑团查询视图。');
}

async function resultOf(work) {
  try { return await work(); }
  catch (error) { return { text: error instanceof Error ? error.message : String(error), failed: true }; }
}

export function tabletopBotTools(tabletop, skillDirectory) {
  return [
    { ...boardTool, handler: args => resultOf(() => JSON.stringify(readView(tabletop.botState(), args))) },
    { ...rulesTool, handler: args => resultOf(() => {
      const part = args?.part ?? 'bot';
      if (part === 'starter') return readStarterGuide();
      if (!Object.hasOwn(guideFiles, part)) throw new Error('请选择 bot、skill、setup 或 starter。');
      return readFile(join(skillDirectory, guideFiles[part]), 'utf8');
    }) },
    { ...actTool, handler: args => resultOf(() => {
      if (!Number.isInteger(args?.revision) || args.revision < 0 || typeof args.action?.type !== 'string') {
        throw new Error('请提供最新 revision 和一个动作。');
      }
      const { conflict, state, importedMapId } = tabletop.botChange(args.revision, args.action);
      if (conflict) return JSON.stringify({ conflict: true, ...overview(state) });
      const { type, id } = args.action;
      const actor = state.actors.find(actor => actor.id === id);
      return JSON.stringify({
        ok: true, revision: state.revision, mapId: state.mapId,
        ...(importedMapId ? { importedMapId } : {}),
        ...(type === 'random' ? { result: state.rolls[0] } : {}),
        ...(actor ? { actor: describeActor(actor, state.campaign) } : {}),
      });
    }) },
  ];
}
