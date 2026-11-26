import { randomInt, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { flightActor, moveFlight, playFlightCpu, restoreFlight, rollFlight, startFlight } from './flight.js';

const dice = new Map([['d4', 4], ['d6', 6], ['d8', 8], ['d10', 10], ['d20', 20], ['d100', 100]]);
export const dieNames = [...dice.keys()];
const moves = ['石头', '剪刀', '布'];
const games = ['dice', 'coin', 'rps', 'flight'];
const pageSize = 20;
const roundLifetime = 30 * 60 * 1000;
const maxPendingRounds = 128;
const roundIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const outcomeText = botName => ({ draw: '平局！', win: '主人赢啦！', lose: `${botName}赢啦！` });

function result(game, details, id = randomUUID()) {
  return { id, at: new Date().toISOString(), game, ...details };
}

export function coinResult() {
  return result('coin', { face: randomInt(2) === 0 ? '正面' : '反面' });
}

function rollDieValue(die) {
  const sides = dice.get(die);
  return sides === undefined ? null : randomInt(1, sides + 1);
}

export function dieResult(die) {
  const value = rollDieValue(die);
  return value === null ? null : result('dice', { die, value });
}

function randomMove() {
  return moves[randomInt(moves.length)];
}

export function isMove(move) {
  return moves.includes(move);
}

function judge(player, bot) {
  if (player === bot) return 'draw';
  return moves[(moves.indexOf(player) + 1) % moves.length] === bot ? 'win' : 'lose';
}

export function judgeRound(player, bot, botName = 'Bot') {
  return outcomeText(botName)[judge(player, bot)];
}

export function rpsResult(player, bot = randomMove(), roundId) {
  return result('rps', { player, bot, outcome: judge(player, bot) }, roundId);
}

export function replyFor(entry, botName = 'Bot') {
  if (entry.game === 'coin') return `${botName}抛出了一枚硬币，落下的是${entry.face}！`;
  if (entry.game === 'dice') return `${botName}的 ${entry.die} 掷出了 ${entry.value} 点！`;
  return `主人出了${entry.player}，${botName}出了${entry.bot}。${outcomeText(botName)[entry.outcome]}`;
}

export class Arcade {
  #directory;
  #botName;
  #db;
  #pending = new Map();

  constructor(dataDir, botName = 'Bot') {
    this.#directory = join(dataDir, 'qiqi-mini-games');
    this.#botName = botName;
  }

  #database() {
    if (this.#db) return this.#db;
    mkdirSync(this.#directory, { recursive: true });
    const db = new DatabaseSync(join(this.#directory, 'history.sqlite'), { timeout: 5000 });
    try {
      db.exec(`
        CREATE TABLE IF NOT EXISTS completed_rounds (
          sequence INTEGER PRIMARY KEY,
          id TEXT NOT NULL UNIQUE,
          game TEXT NOT NULL,
          entry TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS completed_rounds_by_game
          ON completed_rounds (game, sequence DESC);
        CREATE TABLE IF NOT EXISTS flight_match (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          state TEXT NOT NULL
        );
      `);
      this.#db = db;
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  record(entry) {
    this.#database().prepare(
      'INSERT INTO completed_rounds (id, game, entry) VALUES (?, ?, ?)',
    ).run(entry.id, entry.game, JSON.stringify(entry));
    return entry;
  }

  history(game, offset = 0) {
    if (!games.includes(game)) throw new Error('未知的小游戏。');
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('无效的历史记录位置。');
    const rows = this.#database().prepare(`
      SELECT entry FROM completed_rounds WHERE game = ?
      ORDER BY sequence DESC LIMIT ? OFFSET ?
    `).all(game, pageSize + 1, offset);
    return { entries: rows.slice(0, pageSize).map(row => JSON.parse(row.entry)), hasMore: rows.length > pageSize };
  }

  prepareRps() {
    const now = Date.now();
    for (const [id, round] of this.#pending) {
      if (round.expiresAt <= now) this.#pending.delete(id);
    }
    if (this.#pending.size >= maxPendingRounds) throw new Error('待出招的猜拳太多，请先完成已有的对局。');

    const roundId = randomUUID();
    this.#pending.set(roundId, { bot: randomMove(), expiresAt: now + roundLifetime });
    return { roundId };
  }

  resolveRps(roundId, move) {
    if (typeof roundId !== 'string' || !roundIdPattern.test(roundId)) throw new Error('这局猜拳已失效，请重新开一局。');
    if (!isMove(move)) throw new Error('请出石头、剪刀或布。');

    const pending = this.#pending.get(roundId);
    if (!pending) {
      const saved = this.#database().prepare(
        "SELECT entry FROM completed_rounds WHERE id = ? AND game = 'rps'",
      ).get(roundId);
      if (!saved) throw new Error('这局猜拳已失效，请重新开一局。');
      const entry = JSON.parse(saved.entry);
      if (entry.player !== move) throw new Error('这局猜拳已经结算，不能更换出招。');
      return entry;
    }

    if (pending.expiresAt <= Date.now()) {
      this.#pending.delete(roundId);
      throw new Error('这局猜拳已失效，请重新开一局。');
    }

    const entry = this.record(rpsResult(move, pending.bot, roundId));
    this.#pending.delete(roundId);
    return entry;
  }

  flightState() {
    const row = this.#database().prepare('SELECT state FROM flight_match WHERE singleton = 1').get();
    return row ? restoreFlight(JSON.parse(row.state), this.#botName) : null;
  }

  #changeFlight(update) {
    const db = this.#database();
    db.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.flightState();
      const next = update(previous);
      if (next) {
        db.prepare(`
          INSERT INTO flight_match (singleton, state) VALUES (1, ?)
          ON CONFLICT (singleton) DO UPDATE SET state = excluded.state
        `).run(JSON.stringify(next));
        if (next.status === 'finished' && previous?.status !== 'finished') {
          const { id, participants, winner, turns } = next;
          this.record(result('flight', { participants, winner, turns }, id));
        }
      } else {
        db.exec('DELETE FROM flight_match WHERE singleton = 1');
      }
      db.exec('COMMIT');
      return next;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  #advanceFlight(id, rev, update) {
    return this.#changeFlight(state => {
      if (!state || state.id !== id || state.rev !== rev) throw new Error('对局已更新，请刷新棋盘后再试。');
      if (state.status !== 'playing') throw new Error('这局飞行棋已经结束。');
      const next = update(state);
      return next ? { ...next, rev: state.rev + 1 } : null;
    });
  }

  flightStart(seats) {
    return this.#changeFlight(state => {
      if (state?.status === 'playing') throw new Error('已有一局飞行棋在进行中。');
      return startFlight(seats, this.#botName);
    });
  }

  flightEnd(id, rev) {
    return this.#advanceFlight(id, rev, () => null);
  }

  flightRoll(id, rev, role) {
    return this.#advanceFlight(id, rev, state => {
      if (flightActor(state).role !== role) throw new Error('还没轮到这个角色掷骰子。');
      if (state.roll !== null) throw new Error('请先选择一颗飞机。');
      return rollFlight(state, rollDieValue('d6'));
    });
  }

  flightMove(id, rev, piece, role) {
    return this.#advanceFlight(id, rev, state => {
      if (flightActor(state).role !== role) throw new Error('还没轮到这个角色走棋。');
      return moveFlight(state, piece);
    });
  }

  flightCpu(id, rev) {
    return this.#advanceFlight(id, rev, state => {
      if (flightActor(state).role !== 'cpu') throw new Error('现在没有轮到人机。');
      return playFlightCpu(state, rollDieValue('d6'));
    });
  }

  close() {
    this.#pending.clear();
    this.#db?.close();
    this.#db = undefined;
  }
}
