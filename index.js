import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Arcade, coinResult, dieNames, dieResult, isMove, replyFor, rpsResult } from './games.js';
import { flightActor, flightBoard } from './flight.js';
import { Tabletop } from './tabletop.js';
import { readStarterGuide, tabletopBotTools, tabletopToolDescribes } from './tabletop-tools.js';
import { HandoffStore } from './handoff.js';

export { judgeRound } from './games.js';

const id = 'qiqi-mini-games';
const label = '小游戏';
const diceList = 'd4、d6、d8、d10、d20 或 d100';
const qqGameCommands = Symbol.for('cortico.qiqi-mini-games.qq-commands');
const promptPath = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const coinArtworkUrl = new URL('./coin-art.png', import.meta.url);
const handoffSkillDirectory = fileURLToPath(new URL('./skills/wfrp4-session-setup/', import.meta.url));
const handoffReads = ['handoffDiscovery', 'handoffDownload', 'handoffSkill'];
const handoffOperatorMethods = ['handoffBegin', 'handoffAdd', 'handoffPublish', 'handoffList', 'handoffRevoke'];
const discoveryPath = '/api/webui/providers/world%3Aqiqi-mini-games/panels/arcade/handoffDiscovery';

export function playQQCommand(text, { isPrivate, senderId, ownerQQ, botName = 'Bot' }, save = () => {}) {
  const command = /^[／/](抛硬币|骰子|掷骰子|猜拳|主人猜拳)(?:\s+(.+))?$/u.exec(text.trim());
  if (!command) return null;
  const [, game, value = ''] = command;
  let entry;
  if (game === '抛硬币') {
    if (value) return '抛硬币用法 /抛硬币';
    entry = coinResult();
  } else if (game === '骰子' || game === '掷骰子') {
    entry = dieResult(value.toLowerCase());
    if (!entry) return `请选${diceList}，例如 /骰子 d20。`;
  } else {
    if (!isPrivate) return `主人猜拳请来 QQ 私聊找${botName}玩。`;
    const owner = typeof ownerQQ === 'string' ? ownerQQ.trim() : '';
    if (!/^[1-9]\d{4,11}$/.test(owner)) return '主人猜拳还没设置主人账号。';
    if (String(senderId) !== owner) return `这局是${botName}和主人的专场。`;
    if (!isMove(value)) return '请发 /猜拳 石头、/猜拳 剪刀 或 /猜拳 布。';
    entry = rpsResult(value);
  }

  save(entry);
  return replyFor(entry, botName);
}

const coinTool = {
  name: 'mini_game_flip_coin',
  description: '用户明确请你抛硬币时调用。随机返回正面或反面，按照工具结果回复。',
  parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
  tags: ['read', 'write'],
};
const dieTool = {
  name: 'mini_game_roll_die',
  description: '用户明确请你掷骰子时调用。按指定类型掷一次，按照工具结果回复。用户未指明类型时先询问。',
  parameters: {
    type: 'object',
    properties: { die: { type: 'string', enum: dieNames } },
    required: ['die'],
    additionalProperties: false,
  },
  tags: ['read', 'write'],
};
const boardTool = {
  name: 'mini_game_flight_board',
  description: '查看当前飞行棋棋盘、每架飞机的位置、当前回合和合法走法。',
  parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
  tags: ['read'],
};
const playTool = {
  name: 'mini_game_flight_play',
  description: '只在本地 Bot 自己的飞行棋回合掷骰或走棋。使用最新棋盘的 id 和 rev；move 时填 choices 中的飞机编号。返回新棋盘。',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string' }, rev: { type: 'integer', minimum: 0 },
      action: { type: 'string', enum: ['roll', 'move'] },
      plane: { type: 'integer', minimum: 1, maximum: 4 },
    },
    required: ['id', 'rev', 'action'], additionalProperties: false,
  },
  tags: ['act'],
};
const turnEvent = `${id}.flight-turn`;
const describe = {
  tools: [
    { ...coinTool, summary: { zh: '抛一枚硬币', en: 'Flip a coin' } },
    { ...dieTool, summary: { zh: `掷一次 ${diceList}`, en: 'Roll a d4, d6, d8, d10, d20, or d100' } },
    { ...boardTool, summary: { zh: '读取飞行棋棋盘', en: 'Read the flight board' } },
    { ...playTool, summary: { zh: '掷骰或走棋', en: 'Roll or move in flight' } },
    ...tabletopToolDescribes,
  ],
  events: [{ type: turnEvent, description: { zh: '轮到本地 Bot 下飞行棋', en: 'Flight turn for the local bot' }, trigger: 'flush' }],
};

export default {
  id,
  label,
  defaults: () => ({ enabled: false, ownerQQ: '' }),
  describe,
  create({ cfg, botDir, dataDir, botName }) {
    const name = botName?.trim() || 'Bot';
    const arcade = new Arcade(dataDir, name);
    const tabletop = new Tabletop(dataDir, name);
    const tabletopTools = tabletopBotTools(tabletop, handoffSkillDirectory);
    const handoff = new HandoffStore(dataDir, { skillDirectory: handoffSkillDirectory });
    let host;
    let turnTimer;
    let lastNotice;

    async function notifyBot(state, retry = false) {
      if (!host || state?.status !== 'playing' || flightActor(state).role !== 'bot') return;
      const key = `${state.id}:${state.rev}`;
      const previous = lastNotice;
      if (previous?.key === key && (!retry || Date.now() - previous.time < 5000)) return;
      const notice = { key, time: Date.now() };
      lastNotice = notice;
      try {
        await host.pushEvent({
          type: turnEvent, source: id, senderKey: id, origin: 'internal', ts: new Date().toISOString(),
          text: '飞行棋轮到你的 Bot 座位。用 mini_game_flight_board 看棋盘，再用 mini_game_flight_play 行动。',
          meta: { matchId: state.id, revision: state.rev },
        }, { trigger: 'flush' });
      } catch (error) {
        if (lastNotice === notice) lastNotice = previous;
        throw error;
      }
    }

    function scheduleTurn(state, fromBot = false) {
      clearTimeout(turnTimer);
      if (!host || state?.status !== 'playing') return;
      const role = flightActor(state).role;
      if (role === 'player' || (role === 'bot' && fromBot)) return;
      turnTimer = setTimeout(async () => {
        if (!host) return;
        try {
          const current = arcade.flightState();
          if (current?.id !== state.id || current.rev !== state.rev) return;
          if (role === 'cpu') scheduleTurn(arcade.flightCpu(state.id, state.rev));
          else await notifyBot(current);
        } catch (error) {
          host?.log?.warn('飞行棋自动回合未推进', { err: String(error) });
        }
      }, 950);
      turnTimer.unref();
    }

    async function playForBot(args) {
      try {
        const { id, rev, action, plane } = args ?? {};
        let next;
        if (action === 'roll') next = arcade.flightRoll(id, rev, 'bot');
        else if (action === 'move' && Number.isInteger(plane) && plane >= 1 && plane <= 4) {
          next = arcade.flightMove(id, rev, plane - 1, 'bot');
        } else throw new Error('请用 roll 掷骰，或用 move 选择 1 到 4 号机。');
        scheduleTurn(next, true);
        return JSON.stringify(flightBoard(next));
      } catch (error) {
        return { text: error.message, failed: true };
      }
    }

    const handleCommand = (text, isPrivate, senderId) => {
      try {
        return playQQCommand(text, { isPrivate, senderId, ownerQQ: cfg.ownerQQ, botName: name }, entry => arcade.record(entry));
      } catch (error) {
        host?.log?.error('小游戏历史记录保存失败', { err: String(error) });
        return '这局没能保存，请稍后再试。';
      }
    };
    return {
      id,
      envPromptVars: () => ({}),
      tools: () => [
        { ...coinTool, handler: async () => replyFor(arcade.record(coinResult()), name) },
        {
          ...dieTool,
          handler: async args => {
            const entry = dieResult(args?.die);
            return entry ? replyFor(arcade.record(entry), name) : { text: `请选${diceList}。`, failed: true };
          },
        },
        { ...boardTool, handler: async () => JSON.stringify(flightBoard(arcade.flightState())) },
        { ...playTool, handler: playForBot },
        ...tabletopTools,
      ],
      async start(worldHost) {
        host = worldHost;
        const commands = globalThis[qqGameCommands] ??= new Map();
        commands.set(botDir, handleCommand);
        scheduleTurn(arcade.flightState());
      },
      async stop() {
        clearTimeout(turnTimer);
        host = undefined;
        lastNotice = undefined;
        const commands = globalThis[qqGameCommands];
        if (commands?.get(botDir) === handleCommand) commands.delete(botDir);
        arcade.close();
        tabletop.close();
        await handoff.close();
      },
      webUi: () => ({
        panels: [{
          id: 'arcade', title: label, getMethods: handoffReads,
          description: `Agent 交接协议入口 ${discoveryPath}。使用发布者提供的领取链接读取交接包。`,
        }],
        async invoke(panel, method, args) {
          if (panel !== 'arcade') throw new Error('未知的小游戏面板。');
          if (method === 'handoffDiscovery' && args.length === 0) return {
            schema: 'cortico.tabletop-handoff/v1', kind: 'discovery', requiresClaimLink: true,
            instructions: '使用发布者提供的领取链接查看交接包清单。收到 ZIP 时，先读取根目录的 HANDOFF.json。',
          };
          if (handoffReads.includes(method) || handoffOperatorMethods.includes(method)) return handoff.invoke(method, args);
          if (method === 'gameInfo') return { botName: name };
          if (method === 'tabletopState') return tabletop.state(args[0]);
          if (method === 'tabletopStarterGuide') return readStarterGuide();
          if (method === 'tabletopChange') return tabletop.change(args[0], args[1], args[2]);
          if (method === 'tabletopImage') return tabletop.image(args[0], args[1]);
          if (method === 'coinArtwork') {
            const png = await readFile(coinArtworkUrl);
            return { $binary: { mime: 'image/png', base64: png.toString('base64') } };
          }
          if (method === 'history') return arcade.history(args[0], args[1]);
          if (method === 'flipCoin') return arcade.record(coinResult());
          if (method === 'rollDie') {
            const entry = dieResult(args[0]);
            if (!entry) throw new Error(`请选${diceList}。`);
            return arcade.record(entry);
          }
          if (method === 'prepareRps') return arcade.prepareRps();
          if (method === 'resolveRps') return arcade.resolveRps(args[0], args[1]);
          if (method === 'flightState') return arcade.flightState();
          if (method === 'flightWakeBot') {
            const state = arcade.flightState();
            if (!state || state.id !== args[0] || state.rev !== args[1]) throw new Error('对局已更新。');
            await notifyBot(state, true);
            return state;
          }
          let next;
          switch (method) {
            case 'flightStart': next = arcade.flightStart(args[0]); break;
            case 'flightEnd': next = arcade.flightEnd(args[0], args[1]); break;
            case 'flightRoll': next = arcade.flightRoll(args[0], args[1], 'player'); break;
            case 'flightMove': next = arcade.flightMove(args[0], args[1], args[2], 'player'); break;
            default: throw new Error('未知的小游戏操作。');
          }
          scheduleTurn(next);
          return next;
        },
        promptDocs: [{
          key: `worlds.${id}.envPrompt`,
          title: '小游戏 · 环境提示词',
          path: promptPath,
          role: 'envPrompt',
          vars: [],
        }],
        config: [{
          id: `world:${id}`,
          owner: `world:${id}`,
          schema: {
            type: 'object',
            title: label,
            properties: {
              [`worlds.${id}.ownerQQ`]: {
                type: 'string',
                title: '主人 QQ 号',
                description: '填写主人的 QQ 账号。该账号可在私聊发送 /猜拳 石头、/猜拳 剪刀 或 /猜拳 布。',
                default: '',
                'x-hot': true,
              },
            },
          },
        }],
      }),
    };
  },
};
