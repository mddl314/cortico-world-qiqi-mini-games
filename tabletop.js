import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { coinResult, isMove, rpsResult } from './games.js';

const terrainTypes = ['plain', 'grass', 'forest', 'water', 'rock', 'sand', 'road', 'wall', 'swamp', 'snow'];
const roles = ['player', 'npc', 'monster'];
const mapKinds = ['route', 'temporary', 'backup'];
const initialMapId = 'map-initial';
const maxMaps = 80;
const maxMembers = 40;
const statLimit = 1000000;
const imageLimit = 512 * 1024;
const localBotIdentity = Symbol('local tabletop Bot');
const starterModule = new URL('./starter/morr.json', import.meta.url);
const botActions = new Set([
  'createMap', 'importMap', 'saveGmScreen', 'switchMap', 'renameMap', 'reorderMap', 'cloneMap', 'resize', 'paint',
  'move', 'saveActor', 'importActors', 'updateActorStats', 'random',
]);

function setupTabletop(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tabletop_board (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      state TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tabletop_images (
      id TEXT PRIMARY KEY,
      mime TEXT NOT NULL,
      data BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tabletop_saves (id TEXT PRIMARY KEY, state TEXT NOT NULL);
  `);
}

function tabletopState(db) {
  const saved = db.prepare('SELECT state FROM tabletop_board WHERE singleton = 1').get();
  const state = saved ? JSON.parse(saved.state) : { revision: 0, width: 16, height: 12, terrain: {}, actors: [], rolls: [] };
  const saves = state.saves ?? [{ id: 'legacy', module: '原有存档', name: '现有棋盘' }];
  const saveId = state.saveId ?? 'legacy';
  if (state.maps) return { ...state, saves, saveId };
  const positions = {};
  const actors = state.actors.map(({ position, ...actor }) => {
    if (position) positions[actor.id] = position;
    return {
      ...actor,
      ownerId: null,
      meters: { hp: null, mp: null },
      attributes: actor.attributes.map(attribute => ({ ...attribute, modifier: 0 })),
    };
  });
  return {
    revision: state.revision, actors, rolls: state.rolls,
    mapId: initialMapId,
    maps: [{ id: initialMapId, name: '起始地图', kind: 'route', width: state.width, height: state.height, terrain: state.terrain, positions }],
    campaign: { phase: 'sandbox', members: [] }, saves, saveId,
  };
}

function integer(value, min, max, message) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(message);
  return value;
}

function text(value, length, label) {
  if (typeof value !== 'string' || value.length > length) throw new Error(`${label}最多 ${length} 字。`);
  return value.trim();
}

function nameField(value, label) {
  const name = text(value, 60, label);
  if (!name) throw new Error(`请填写${label}。`);
  return name;
}

function credentialHash(key) {
  return typeof key === 'string' && /^[0-9a-f]{64}$/iu.test(key)
    ? createHash('sha256').update(key.toLowerCase()).digest('hex') : null;
}

function identity(campaign, key) {
  if (key === localBotIdentity) return campaign.members.find(member => member.bot === true) ?? null;
  const hash = credentialHash(key);
  return hash ? campaign.members.find(member => member.credential === hash) ?? null : null;
}

function activeMap(state) {
  return state.maps.find(map => map.id === state.mapId);
}

function boardView(state, key, botName) {
  const member = identity(state.campaign, key);
  const { phase, members, inviteCode } = state.campaign;
  const isBot = key === localBotIdentity;
  const role = phase === 'sandbox' && !isBot ? 'gm' : member?.role ?? 'spectator';
  const campaign = {
    phase, role, memberId: member?.id ?? null, botName,
    members: role === 'spectator' ? [] : members.map(({ id, name, role, bot }) => ({ id, name, role, ...(bot === true ? { bot: true } : {}) })),
    ...(!isBot && role === 'gm' && phase === 'lobby' ? { inviteCode } : {}),
  };
  if (role === 'spectator') {
    return { revision: state.revision, width: 16, height: 12, terrain: {}, actors: [], rolls: [], maps: [], mapId: null, campaign };
  }
  const map = activeMap(state);
  return {
    revision: state.revision, width: map.width, height: map.height, terrain: map.terrain,
    actors: state.actors.filter(actor => role === 'gm' || actor.role === 'player' || Object.hasOwn(map.positions, actor.id))
      .map(actor => ({ ...actor, position: map.positions[actor.id] ?? null })), rolls: state.rolls,
    maps: (role === 'gm' ? state.maps : [map]).map(({ id, name, kind }) => ({ id, name, kind })),
    mapId: map.id, campaign,
    saveId: state.saveId,
    saves: role === 'gm' ? state.saves : state.saves.filter(save => save.id === state.saveId),
    ...(member?.role === 'gm' ? { gmScreen: map.gmScreen ?? null } : {}),
  };
}

function saveData(state) {
  const { actors, rolls, mapId, maps } = state;
  return { actors, rolls, mapId, maps };
}

function storeSave(db, id, data) {
  db.prepare('INSERT INTO tabletop_saves (id,state) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state')
    .run(id, JSON.stringify(data));
}

function addSave(state, db, module, name, data) {
  if (state.saves.length >= 120) throw new Error('最多可保留 120 幕存档。');
  if (state.saves.some(save => save.module === module && save.name === name)) throw new Error('此模组已有同名幕存档。');
  const id = randomUUID();
  state.saves.push({ id, module, name });
  storeSave(db, id, data);
  return id;
}

function openSave(state, db, id) {
  if (state.saveId === id) return;
  const target = state.saves.find(save => save.id === id);
  if (!target) throw new Error('找不到这一幕存档。');
  const current = state.saves.find(save => save.id === state.saveId);
  if (state.campaign.phase === 'active' && target.module !== current.module) throw new Error('结束当前会话后再切换到另一模组。');
  const packed = db.prepare('SELECT state FROM tabletop_saves WHERE id = ?').get(id);
  if (!packed) throw new Error('这一幕的存档内容不存在。');
  const next = JSON.parse(packed.state);
  if (state.campaign.phase !== 'sandbox') {
    state.campaign.assignments ??= Object.fromEntries(state.actors.filter(actor => actor.ownerId).map(actor => [actor.id, actor.ownerId]));
    for (const actor of next.actors) actor.ownerId = actor.role === 'player' ? state.campaign.assignments[actor.id] ?? null : null;
  } else for (const actor of next.actors) actor.ownerId = null;
  storeSave(db, state.saveId, saveData(state));
  db.prepare('DELETE FROM tabletop_saves WHERE id = ?').run(id);
  Object.assign(state, next, { saveId: id });
}

function importModule(state, db, input, member, bundled = false) {
  const module = nameField(input?.module, '模组名称');
  if (!Array.isArray(input.acts) || !input.acts.length || input.acts.length > 24) throw new Error('一个模组需要提供 1–24 幕。');
  const roster = input.actors ?? [];
  if (!Array.isArray(roster) || roster.length > 120) throw new Error('一个模组最多 120 个角色。');
  const actors = roster.map(actor => ({ id: randomUUID(), ...actorFields(actor), ownerId: null, imageId: null }));
  return input.acts.map(act => {
    const name = nameField(act?.name, '幕名称');
    if (!Array.isArray(act.maps) || !act.maps.length || act.maps.length > maxMaps) throw new Error('每幕须至少有一张地图。');
    const maps = act.maps.map(source => importMap({ actors, maps: [] }, source, member, bundled));
    const entry = act.entryMap === undefined ? maps[0] : maps.find(map => map.name === act.entryMap);
    if (!entry) throw new Error(`「${name}」的入口地图不存在。`);
    return addSave(state, db, module, name, { actors, rolls: [], mapId: entry.id, maps });
  });
}

function openStarter(state, db, member) {
  if (state.campaign.phase === 'active') throw new Error('请在正式开团前载入入门模组。');
  const existing = state.saves.find(save => save.starter === 'morr');
  if (existing) return openSave(state, db, existing.id);
  const pack = JSON.parse(readFileSync(starterModule, 'utf8'));
  const used = new Set(state.saves.map(save => save.module));
  const title = pack.module;
  for (let copy = 1; used.has(pack.module); copy++) {
    pack.module = copy === 1 ? `${title}（入门）` : `${title}（入门 ${copy}）`;
  }
  const [first] = importModule(state, db, pack, member, true);
  state.saves.find(save => save.id === first).starter = 'morr';
  openSave(state, db, first);
}

function discardImage(db, imageId) {
  const retained = db.prepare(`SELECT 1 FROM tabletop_saves AS save, json_each(save.state, '$.actors') AS actor
    WHERE json_extract(actor.value, '$.imageId') = ? LIMIT 1`).get(imageId);
  if (!retained) db.prepare('DELETE FROM tabletop_images WHERE id = ?').run(imageId);
}

function coordinates(state, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= state.width || y >= state.height) {
    throw new Error('坐标超出了棋盘。');
  }
  return { x, y };
}

function gmScreenFields(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('城主帷幕须为对象。');
  return {
    scene: text(input.scene ?? '', 12000, '场景描述'),
    branches: text(input.branches ?? '', 12000, '剧情分支'),
    reminders: text(input.reminders ?? '', 12000, '主持提醒'),
  };
}

function importMap(state, source, member, bundled = false) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('请提供地图 JSON 对象。');
  assertMapCapacity(state);
  const kind = source.kind ?? 'route';
  if (!mapKinds.includes(kind)) throw new Error('请选择地图类型。');
  if (source.gmScreen !== undefined && !bundled && member?.role !== 'gm') throw new Error('请先用已登记的 GM 席位导入城主帷幕。');
  const map = {
    id: randomUUID(), name: nameField(source.name, '地图名称'), kind,
    width: integer(source.width, 1, 80, '列数须在 1–80 之间。'),
    height: integer(source.height, 1, 80, '行数须在 1–80 之间。'), terrain: {}, positions: {},
  };
  const terrain = source.terrain ?? [];
  if (!Array.isArray(terrain) || terrain.length > 6400) throw new Error('地图地形须为地形批次数组。');
  const painted = new Set();
  for (const batch of terrain) {
    if (!terrainTypes.includes(batch?.kind) || !Array.isArray(batch.cells) || !batch.cells.length || batch.cells.length > 6400) {
      throw new Error('地形批次须有合法 kind 和非空 cells。');
    }
    for (const cell of batch.cells) {
      const { x, y } = coordinates(map, cell?.x, cell?.y);
      const key = `${x},${y}`;
      if (painted.has(key)) throw new Error(`同一格重复设置地形（列 ${x + 1}，行 ${y + 1}）。`);
      painted.add(key);
      if (batch.kind !== 'plain') map.terrain[key] = batch.kind;
    }
  }
  const tokens = source.tokens ?? [];
  if (!Array.isArray(tokens) || tokens.length > 120) throw new Error('地图棋子须为数组，最多 120 枚。');
  for (const token of tokens) {
    const position = coordinates(map, token?.x, token?.y);
    const matches = token.actorId === undefined
      ? state.actors.filter(actor => actor.name === token.name)
      : state.actors.filter(actor => actor.id === token.actorId);
    if (matches.length !== 1) throw new Error(`棋子「${token.name || token.actorId || '未命名'}」须匹配一个已有角色。先导入角色，同名时用 actorId。`);
    const [actor] = matches;
    if (Object.hasOwn(map.positions, actor.id)) throw new Error(`角色「${actor.name}」在地图上重复摆放。`);
    map.positions[actor.id] = position;
  }
  if (source.gmScreen !== undefined) map.gmScreen = gmScreenFields(source.gmScreen);
  return map;
}

function actorIndex(state, id) {
  const index = state.actors.findIndex(actor => actor.id === id);
  if (index < 0) throw new Error('这个角色已不存在。');
  return index;
}

function statModifier(value) {
  return integer(value, -statLimit, statLimit, '临时修正值须为 -1000000 到 1000000 的整数。');
}

function metersFor(value, previous = { hp: null, mp: null }, canSetMaximum = true) {
  if (value === undefined) return previous;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请输入有效的生命值与法力值。');
  return Object.fromEntries(['hp', 'mp'].map(kind => {
    if (!Object.hasOwn(value, kind)) return [kind, previous[kind]];
    const meter = value[kind];
    const original = previous[kind];
    if (meter === null) {
      if (!canSetMaximum && original !== null) throw new Error('只有 GM 可以停用资源条。');
      return [kind, null];
    }
    if (!meter || typeof meter !== 'object' || Array.isArray(meter)) throw new Error('资源条须包含当前值与上限。');
    const max = meter.max ?? original?.max;
    if (!canSetMaximum && (!original || max !== original.max)) throw new Error('只有 GM 可以设置资源上限。');
    integer(max, 0, statLimit, '资源上限须为 0 到 1000000 的整数。');
    const current = integer(meter.current ?? original?.current, 0, max, '资源当前值须为 0 到上限之间的整数。');
    return [kind, { current, max }];
  }));
}

function actorFields(input, previous) {
  const { role, name } = input ?? {};
  if (!roles.includes(role)) throw new Error('角色类型须为玩家、NPC 或怪物。');
  const title = text(name, 60, '角色名称');
  if (!title) throw new Error('请填写角色名称。');
  const attributes = input.attributes ?? [];
  const rows = Array.isArray(attributes) ? attributes
    : typeof attributes === 'object' ? Object.entries(attributes).map(([label, value]) => ({ label, value })) : null;
  if (!rows || rows.length > 40) throw new Error('每个角色最多 40 条属性。');
  const previousModifiers = new Map();
  for (const { label, modifier } of previous?.attributes ?? []) {
    if (!previousModifiers.has(label)) previousModifiers.set(label, []);
    previousModifiers.get(label).push(modifier);
  }
  return {
    role, name: title, meters: metersFor(input.meters, previous?.meters),
    attributes: rows.map(row => {
      const label = text(row?.label, 60, '属性名称');
      if (!label) throw new Error('请填写每条属性的名称。');
      const value = row.value == null ? '' : ['number', 'boolean'].includes(typeof row.value) ? String(row.value) : row.value;
      const previousModifier = previousModifiers.get(label)?.shift() ?? 0;
      const modifier = row.modifier === undefined ? previousModifier : statModifier(row.modifier);
      return { label, value: text(value, 500, '属性值'), modifier };
    }),
  };
}

function updateActorStats(actor, action, isGm) {
  actor.meters = metersFor(action.meters, actor.meters, isGm);
  if (action.modifiers === undefined) return;
  if (!Array.isArray(action.modifiers) || action.modifiers.length !== actor.attributes.length) throw new Error('角色属性已更新，请刷新后重试。');
  actor.attributes.forEach((attribute, index) => { attribute.modifier = statModifier(action.modifiers[index]); });
}

function saveImage(db, payload) {
  const match = typeof payload === 'string' && payload.length <= Math.ceil(imageLimit / 3) * 4 + 30
    ? /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(payload) : null;
  if (!match) throw new Error('棋子图片须为 PNG、JPEG、WebP 或 GIF，最大 512 KB。');
  const bytes = Buffer.from(match[2], 'base64');
  const signatures = {
    png: () => bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    jpeg: () => bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
    webp: () => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
    gif: () => ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)),
  };
  const type = match[1];
  if (bytes.length > imageLimit || bytes.toString('base64') !== match[2] || !signatures[type]()) {
    throw new Error('棋子图片无效或超过 512 KB。');
  }
  const id = randomUUID();
  db.prepare('INSERT INTO tabletop_images (id, mime, data) VALUES (?, ?, ?)').run(id, `image/${type}`, bytes);
  return id;
}

function tabletopImage(db, id) {
  if (typeof id !== 'string') throw new Error('无效的棋子图片。');
  const row = db.prepare('SELECT mime, data FROM tabletop_images WHERE id = ?').get(id);
  if (!row) throw new Error('棋子图片不存在。');
  return { $binary: { mime: row.mime, base64: Buffer.from(row.data).toString('base64') } };
}

function randomResult(input) {
  const { kind } = input;
  const at = new Date().toISOString();
  if (kind === 'dice') {
    const sides = integer(input.sides, 2, 1000, '骰子面数须在 2–1000 之间。');
    const count = integer(input.count, 1, 50, '每次可掷 1–50 颗骰子。');
    const modifier = integer(input.modifier, -10000, 10000, '修正值须在 -10000 到 10000 之间。');
    const values = Array.from({ length: count }, () => randomInt(1, sides + 1));
    return { kind, at, sides, count, modifier, values, total: values.reduce((sum, value) => sum + value, modifier) };
  }
  if (kind === 'coin') return { kind, at, face: coinResult().face };
  if (kind === 'rps') {
    if (!isMove(input.move)) throw new Error('请选择石头、剪刀或布。');
    const { player, bot, outcome } = rpsResult(input.move);
    return { kind, at, player, opponent: bot, outcome };
  }
  throw new Error('未知的投掷类型。');
}

function authorizeAction(state, member, action, key) {
  if (key === localBotIdentity) {
    if (!member) throw new Error('本地 Bot 尚未获得跑团席位。');
    if (!botActions.has(action?.type)) throw new Error('此操作只能由 WebUI 管理。');
  }
  const { phase } = state.campaign;
  if (phase === 'sandbox' || member?.role === 'gm') return;
  if (phase === 'lobby' && action?.type === 'joinLobby') return;
  if (phase === 'active' && member?.role === 'player') {
    if (action?.type === 'random') return;
    if (action?.type === 'move' || action?.type === 'updateActorStats') {
      const actor = state.actors.find(actor => actor.id === action.id);
      if (actor?.role === 'player' && actor.ownerId === member.id) return;
    }
  }
  throw new Error('当前身份无权执行此操作。');
}

function mapIndex(state, id) {
  const index = state.maps.findIndex(map => map.id === id);
  if (index < 0) throw new Error('没有找到这张地图。');
  return index;
}

function assertMapCapacity(state) {
  if (state.maps.length >= maxMaps) throw new Error(`一个战役最多保存 ${maxMaps} 张地图。`);
}

function lobbyCredential(key) {
  const credential = credentialHash(key);
  if (!credential) throw new Error('缺少有效的浏览器身份。');
  return credential;
}

function changeTabletop(db, revision, action, key, botName) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const state = tabletopState(db);
    const map = activeMap(state);
    const campaign = state.campaign;
    const member = identity(campaign, key);
    authorizeAction(state, member, action, key);
    if (revision !== state.revision) {
      db.exec('ROLLBACK');
      return { conflict: true, state: boardView(state, key, botName) };
    }
    let importedMapId;
    switch (action?.type) {
      case 'createLobby': {
        if (campaign.phase !== 'sandbox') throw new Error('请先结束当前游戏。');
        if (action.botGm !== undefined && typeof action.botGm !== 'boolean') throw new Error('请选择有效的主持方式。');
        if (action.botGm && !botName) throw new Error('当前部署没有可用的本地 Bot。');
        const name = action.botGm ? botName : nameField(action.displayName, '主持人名称');
        state.campaign = {
          phase: 'lobby', inviteCode: randomBytes(16).toString('hex'),
          members: [{ id: randomUUID(), name, role: 'gm', credential: lobbyCredential(key), ...(action.botGm ? { bot: true } : {}) }],
        };
        break;
      }
      case 'joinLobby': {
        if (campaign.phase !== 'lobby') throw new Error('仅在游戏开始前可加入。');
        if (typeof action.inviteCode !== 'string' || action.inviteCode.trim().toLowerCase() !== campaign.inviteCode) throw new Error('邀请码无效。');
        if (member) throw new Error('此浏览器已经加入游戏。');
        if (campaign.members.length >= maxMembers) throw new Error(`会话最多可加入 ${maxMembers} 人。`);
        const name = nameField(action.displayName, '玩家名称');
        if (campaign.members.some(member => member.name.toLowerCase() === name.toLowerCase())) throw new Error('已有同名成员，请换一个名称。');
        campaign.members.push({ id: randomUUID(), name, role: 'player', credential: lobbyCredential(key) });
        break;
      }
      case 'addBotPlayer': {
        if (campaign.phase !== 'lobby' || member?.role !== 'gm') throw new Error('仅在开局前可由 GM 登记 Bot 玩家。');
        if (!botName) throw new Error('当前部署没有可用的本地 Bot。');
        if (campaign.members.some(member => member.bot === true)) throw new Error('本地 Bot 已拥有本局席位。');
        if (campaign.members.length >= maxMembers) throw new Error(`会话最多可加入 ${maxMembers} 人。`);
        if (campaign.members.some(member => member.name.toLowerCase() === botName.toLowerCase())) {
          throw new Error('已有与本地 Bot 同名的成员，请先调整候场名单。');
        }
        campaign.members.push({ id: randomUUID(), name: botName, role: 'player', bot: true });
        break;
      }
      case 'removeMember': {
        if (campaign.phase !== 'lobby') throw new Error('仅在游戏开始前可移除玩家。');
        const index = campaign.members.findIndex(member => member.id === action.memberId && member.role === 'player');
        if (index < 0) throw new Error('没有找到可移除的玩家。');
        campaign.members.splice(index, 1);
        for (const [actorId, ownerId] of Object.entries(campaign.assignments ?? {})) {
          if (ownerId === action.memberId) delete campaign.assignments[actorId];
        }
        for (const actor of state.actors) {
          if (actor.ownerId === action.memberId) actor.ownerId = null;
        }
        break;
      }
      case 'assignActor': {
        if (campaign.phase !== 'lobby') throw new Error('仅在游戏开始前可分配角色。');
        const actor = state.actors[actorIndex(state, action.id)];
        if (actor.role !== 'player') throw new Error('只能分配玩家角色。');
        if (action.memberId !== null && !campaign.members.some(member => member.id === action.memberId && member.role === 'player')) {
          throw new Error('没有找到要接收角色的玩家。');
        }
        actor.ownerId = action.memberId;
        campaign.assignments ??= Object.fromEntries(state.actors.filter(actor => actor.ownerId).map(actor => [actor.id, actor.ownerId]));
        if (actor.ownerId) campaign.assignments[actor.id] = actor.ownerId;
        else delete campaign.assignments[actor.id];
        break;
      }
      case 'startSession':
        if (campaign.phase !== 'lobby') throw new Error('请先建立筹备室。');
        if (!campaign.members.some(member => member.role === 'player')) throw new Error('至少有一位玩家入席后才能开始。');
        campaign.phase = 'active';
        delete campaign.inviteCode;
        break;
      case 'endSession':
        if (campaign.phase === 'sandbox') throw new Error('当前没有需要结束的游戏。');
        state.campaign = { phase: 'sandbox', members: [] };
        for (const actor of state.actors) actor.ownerId = null;
        break;
      case 'createMap': {
        assertMapCapacity(state);
        if (!mapKinds.includes(action.kind)) throw new Error('请选择地图类型。');
        const width = integer(action.width ?? 16, 1, 80, '列数须在 1–80 之间。');
        const height = integer(action.height ?? 12, 1, 80, '行数须在 1–80 之间。');
        const id = randomUUID();
        state.maps.push({ id, name: nameField(action.name, '地图名称'), kind: action.kind, width, height, terrain: {}, positions: {} });
        state.mapId = id;
        break;
      }
      case 'createSave': {
        const module = nameField(action.module, '模组名称');
        const name = nameField(action.name, '幕名称');
        const id = randomUUID();
        addSave(state, db, module, name, {
          actors: [], rolls: [], mapId: id,
          maps: [{ id, name: '起始地图', kind: 'route', width: 16, height: 12, terrain: {}, positions: {} }],
        });
        break;
      }
      case 'importModuleSave':
        importModule(state, db, action, member);
        break;
      case 'openStarter':
        openStarter(state, db, member);
        break;
      case 'openSave':
        openSave(state, db, action.id);
        break;
      case 'importMap': {
        if (action.activate !== undefined && typeof action.activate !== 'boolean') throw new Error('activate 须为布尔值。');
        const imported = importMap(state, action.map, member);
        state.maps.push(imported);
        importedMapId = imported.id;
        if (action.activate) state.mapId = imported.id;
        break;
      }
      case 'saveGmScreen': {
        if (member?.role !== 'gm') throw new Error('请用已登记的 GM 席位编辑城主帷幕。');
        const target = action.id === undefined ? map : state.maps[mapIndex(state, action.id)];
        target.gmScreen = gmScreenFields(action.gmScreen);
        break;
      }
      case 'switchMap':
        state.mapId = state.maps[mapIndex(state, action.id)].id;
        break;
      case 'renameMap':
        state.maps[mapIndex(state, action.id)].name = nameField(action.name, '地图名称');
        break;
      case 'reorderMap': {
        const index = mapIndex(state, action.id);
        const direction = action.direction;
        if (direction !== -1 && direction !== 1) throw new Error('地图移动方向无效。');
        const kind = state.maps[index].kind;
        for (let next = index + direction; next >= 0 && next < state.maps.length; next += direction) {
          if (state.maps[next].kind !== kind) continue;
          [state.maps[index], state.maps[next]] = [state.maps[next], state.maps[index]];
          break;
        }
        break;
      }
      case 'cloneMap': {
        assertMapCapacity(state);
        const source = state.maps[mapIndex(state, action.id)];
        state.maps.push({ ...structuredClone(source), id: randomUUID(), name: nameField(action.name, '备份名称'), kind: 'backup' });
        break;
      }
      case 'resize': {
        const width = integer(action.width, 1, 80, '列数须在 1–80 之间。');
        const height = integer(action.height, 1, 80, '行数须在 1–80 之间。');
        map.width = width;
        map.height = height;
        for (const key of Object.keys(map.terrain)) {
          const [x, y] = key.split(',').map(Number);
          if (x >= width || y >= height) delete map.terrain[key];
        }
        for (const [id, position] of Object.entries(map.positions)) {
          if (position.x >= width || position.y >= height) delete map.positions[id];
        }
        break;
      }
      case 'paint': {
        if (!terrainTypes.includes(action.terrain) || !Array.isArray(action.cells) || action.cells.length === 0 || action.cells.length > 6400) {
          throw new Error('请选择合法地形和格子。');
        }
        for (const cell of action.cells) {
          const { x, y } = coordinates(map, cell?.x, cell?.y);
          const key = `${x},${y}`;
          if (action.terrain === 'plain') delete map.terrain[key];
          else map.terrain[key] = action.terrain;
        }
        break;
      }
      case 'move': {
        const actor = state.actors[actorIndex(state, action.id)];
        if (action.position === null) delete map.positions[actor.id];
        else map.positions[actor.id] = coordinates(map, action.position?.x, action.position?.y);
        break;
      }
      case 'saveActor': {
        const index = action.id == null ? state.actors.length : actorIndex(state, action.id);
        if (index >= 120) throw new Error('棋盘最多可保存 120 个角色。');
        const previous = state.actors[index];
        const actor = { id: previous?.id ?? randomUUID(), ...actorFields(action.actor, previous), ownerId: previous?.ownerId ?? null, imageId: previous?.imageId ?? null };
        if (actor.role !== 'player' && actor.ownerId) {
          if (campaign.phase === 'active') throw new Error('游戏进行中不能更改已分配角色的类型。');
          actor.ownerId = null;
          if (campaign.assignments) delete campaign.assignments[actor.id];
        }
        if (action.image !== undefined) {
          actor.imageId = action.image === null ? null : saveImage(db, action.image);
          if (previous?.imageId) discardImage(db, previous.imageId);
        }
        state.actors[index] = actor;
        break;
      }
      case 'importActors': {
        if (!Array.isArray(action.actors) || !action.actors.length || state.actors.length + action.actors.length > 120) {
          throw new Error('请导入非空角色数组，导入后最多 120 个角色。');
        }
        state.actors.push(...action.actors.map(input => ({ id: randomUUID(), ...actorFields(input), ownerId: null, imageId: null })));
        break;
      }
      case 'updateActorStats':
        updateActorStats(state.actors[actorIndex(state, action.id)], action, campaign.phase === 'sandbox' || member?.role === 'gm');
        break;
      case 'deleteActor': {
        const index = actorIndex(state, action.id);
        const actor = state.actors[index];
        if (campaign.phase === 'active' && actor.ownerId) throw new Error('游戏进行中不能删除已分配给玩家的角色。');
        state.actors.splice(index, 1);
        if (campaign.assignments) delete campaign.assignments[actor.id];
        for (const map of state.maps) delete map.positions[actor.id];
        if (actor.imageId) discardImage(db, actor.imageId);
        break;
      }
      case 'random':
        state.rolls = [{ ...randomResult(action), ...(member ? { roller: member.name } : {}) }, ...state.rolls].slice(0, 24);
        break;
      default: throw new Error('未知的跑团棋盘操作。');
    }
    state.revision++;
    db.prepare(`INSERT INTO tabletop_board (singleton, state) VALUES (1, ?)
      ON CONFLICT (singleton) DO UPDATE SET state = excluded.state`).run(JSON.stringify(state));
    db.exec('COMMIT');
    return { state: boardView(state, key, botName), ...(importedMapId ? { importedMapId } : {}) };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export class Tabletop {
  #directory;
  #botName;
  #db;

  constructor(dataDir, botName) {
    this.#directory = join(dataDir, 'qiqi-mini-games');
    this.#botName = typeof botName === 'string' ? botName.trim().slice(0, 60) || null : null;
  }

  #database() {
    if (this.#db) return this.#db;
    mkdirSync(this.#directory, { recursive: true });
    const db = new DatabaseSync(join(this.#directory, 'tabletop.sqlite'), { timeout: 5000 });
    try {
      setupTabletop(db);
      this.#db = db;
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  state(key) { return boardView(tabletopState(this.#database()), key, this.#botName); }
  change(revision, action, key) { return changeTabletop(this.#database(), revision, action, key, this.#botName); }
  botState() { return this.state(localBotIdentity); }
  botChange(revision, action) { return this.change(revision, action, localBotIdentity); }

  image(id, key) {
    const db = this.#database();
    const view = boardView(tabletopState(db), key, this.#botName);
    if (view.campaign.role === 'spectator' || !view.actors.some(actor => actor.imageId === id)) {
      throw new Error('当前身份无法读取这张棋子图片。');
    }
    return tabletopImage(db, id);
  }

  close() { this.#db?.close(); this.#db = undefined; }
}
