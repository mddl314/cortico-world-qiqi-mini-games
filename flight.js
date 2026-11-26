import { randomUUID } from 'node:crypto';

export const seatColors = ['红色', '绿色', '蓝色', '黄色'];
const trackSize = 52;
const seatOffset = 13;
const lastShared = 50;
const finish = 56;
const hangar = -1;
const roles = ['player', 'bot', 'cpu'];

const globalCell = (seat, progress) => (seat * seatOffset + progress) % trackSize;

export function startFlight(seats, botName) {
  if (!Array.isArray(seats) || seats.length !== 4 || seats.some(role => role !== null && !roles.includes(role))) {
    throw new Error('请为四个颜色选择角色或留空。');
  }
  if (seats.filter(Boolean).length < 2) throw new Error('至少需要两个座位。');
  if (seats.filter(role => role === 'bot').length > 1) throw new Error('本地 Bot 只能占一个座位。');
  const counts = { player: 0, cpu: 0 };
  const participants = seats.flatMap((role, seat) => role ? [{
    id: `seat${seat}`, role, seat,
    name: role === 'bot' ? botName : `${role === 'player' ? '玩家' : '人机'} ${++counts[role]}`,
  }] : []);
  return {
    id: randomUUID(), rev: 0, participants,
    turn: (participants.find(({ role }) => role === 'player') ?? participants[0]).id,
    status: 'playing',
    planes: Object.fromEntries(participants.map(({ id }) => [id, Array(4).fill(hangar)])),
    roll: null, legal: [], winner: null, turns: 0, lastAction: null,
  };
}

export function restoreFlight(state, botName) {
  if (!state) return null;
  if (state.participants) return {
    ...state,
    participants: state.participants.map(player => player.role === 'bot' ? { ...player, name: botName } : player),
  };
  // The original two-seat opponent used the same rule-based engine as CPU seats.
  const participants = [
    { id: 'owner', role: 'player', seat: state.ownerSeat, name: '玩家 1' },
    { id: 'bot', role: 'cpu', seat: state.botSeat, name: '人机 1' },
  ];
  const action = state.lastAction;
  return {
    ...state, participants,
    lastAction: action && { ...action, captured: action.captured.map(piece => ({
      actor: action.actor === 'owner' ? 'bot' : 'owner', piece,
    })) },
  };
}

export function flightActor(state) {
  return state?.participants.find(({ id }) => id === state.turn);
}

function moveOption(state, piece, roll) {
  const actor = flightActor(state);
  const from = state.planes[actor.id][piece];
  if (from === finish || (from === hangar && roll !== 1 && roll !== 6)) return null;

  const forward = from === hangar ? 0 : from + roll;
  const landed = forward > finish ? finish - (forward - finish) : forward;
  const jumps = from !== hangar && landed % 4 === 0 && landed + 4 <= lastShared;
  const to = jumps ? landed + 4 : landed;
  const captured = [];
  if (to <= lastShared) {
    const cell = globalCell(actor.seat, to);
    for (const opponent of state.participants) {
      if (opponent.id === actor.id) continue;
      state.planes[opponent.id].forEach((progress, index) => {
        if (progress >= 0 && progress <= lastShared && globalCell(opponent.seat, progress) === cell) {
          captured.push({ actor: opponent.id, piece: index });
        }
      });
    }
  }
  return { piece, from, landed, to, captured };
}

function settle(state, roll, move) {
  const actor = flightActor(state);
  const planes = state.planes;
  const nextPlanes = move ? Object.fromEntries(state.participants.map(({ id }) => [id,
    planes[id].map((progress, piece) => {
      if (id === actor.id && piece === move.piece) return move.to;
      return move.captured.some(capture => capture.actor === id && capture.piece === piece) ? hangar : progress;
    }),
  ])) : planes;
  const won = nextPlanes[actor.id].every(progress => progress === finish);
  const extra = roll === 6 && !won;
  const next = state.participants[(state.participants.indexOf(actor) + 1) % state.participants.length];
  return {
    ...state,
    turn: extra || won ? actor.id : next.id,
    status: won ? 'finished' : 'playing',
    planes: nextPlanes, roll: null, legal: [], winner: won ? actor.id : null,
    turns: state.turns + 1,
    lastAction: { actor: actor.id, roll, ...(move ?? { piece: null, from: null, landed: null, to: null, captured: [] }), extra },
  };
}

function optionsFor(state, roll) {
  return state.planes[state.turn].flatMap((_, piece) => {
    const option = moveOption(state, piece, roll);
    return option ? [option] : [];
  });
}

export function rollFlight(state, roll) {
  const options = optionsFor(state, roll);
  return options.length ? { ...state, roll, legal: options.map(option => option.piece) } : settle(state, roll, null);
}

export function moveFlight(state, piece) {
  if (!state.legal.includes(piece)) throw new Error('这架飞机本次不能走，请选择高亮的飞机。');
  return settle(state, state.roll, moveOption(state, piece, state.roll));
}

function score(option) {
  const advance = option.from === hangar ? 15 : option.to - option.from;
  return (option.to === finish ? 100 : 0) + option.captured.length * 30 + advance;
}

export function playFlightCpu(state, roll) {
  const options = optionsFor(state, roll);
  const best = options.reduce((best, option) => !best || score(option) > score(best) ? option : best, null);
  return settle(state, roll, best);
}

export function flightBoard(state) {
  if (!state) return { status: 'no_game' };
  return {
    id: state.id, rev: state.rev, status: state.status, turn: state.turn, winner: state.winner, roll: state.roll,
    players: state.participants.map(({ id, role, seat, name }) => ({
      id, role, name, color: seatColors[seat],
      planes: state.planes[id].map((progress, index) => ({
        plane: index + 1, progress,
        position: progress === hangar ? '机库' : progress === finish ? '终点' : progress > lastShared ? '终点航道' : '外圈',
        ...(progress >= 0 && progress <= lastShared ? { cell: globalCell(seat, progress) } : {}),
      })),
    })),
    choices: state.roll === null ? [] : optionsFor(state, state.roll).map(option => ({
      plane: option.piece + 1, from: option.from, to: option.to,
      captures: option.captured.map(({ actor, piece }) => ({ actor, plane: piece + 1 })),
    })),
  };
}
