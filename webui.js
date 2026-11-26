const games = { dice: '掷骰子', coin: '抛硬币', rps: '主人猜拳', flight: '飞行棋', tabletop: '跑团棋盘', handoff: 'Agent 交接' };
const dice = ['d4', 'd6', 'd8', 'd10', 'd20', 'd100'];
const hands = { 石头: '✊', 剪刀: '✌️', 布: '✋' };
const verdict = (outcome, name) => ({ win: '主人赢啦！', lose: `${name}赢啦！`, draw: '平局！' })[outcome];
const flightSeatLabels = ['红色', '绿色', '蓝色', '黄色'];
const flightRoleLabels = { player: '玩家', bot: 'Bot', cpu: '人机' };
const flightPlayer = (state, id) => state?.participants.find(player => player.id === id);
const palettes = {
  d4: [270, 74], d6: [205, 82], d8: [152, 64], d10: [345, 70], d20: [178, 68], d100: [242, 85],
};

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};

function button(ctx, className, label, action) {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', action, { signal: ctx.signal });
  return node;
}

// Mesh coordinates use +Z as table-up. The canvas looks down at the table from an angle.
const phi = (1 + Math.sqrt(5)) / 2;
const dot = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);
const subtract = (a, b) => a.map((value, index) => value - b[index]);
const cross = ([ax, ay, az], [bx, by, bz]) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
const unit = (v) => v.map(value => value / Math.hypot(...v));
const normal = (points) => unit(cross(subtract(points[1], points[0]), subtract(points[2], points[0])));
const signs = [-1, 1];
const tau = Math.PI * 2;

function hull(vertices) {
  const faces = new Map();
  const tolerance = 1e-7;
  vertices.forEach((a, i) => {
    for (let j = i + 1; j < vertices.length - 1; j++) {
      for (let k = j + 1; k < vertices.length; k++) {
        let n = normal([a, vertices[j], vertices[k]]);
        const distances = vertices.map(point => dot(n, subtract(point, a)));
        if (!Number.isFinite(n[0]) || distances.some(d => d > tolerance) && distances.some(d => d < -tolerance)) continue;
        const face = vertices.filter((point, index) => Math.abs(distances[index]) < tolerance);
        if (dot(n, a) < 0) n = n.map(value => -value);
        const center = face[0].map((_, axis) => face.reduce((sum, p) => sum + p[axis], 0) / face.length);
        const u = unit(subtract(face[0], center));
        const v = cross(n, u);
        const angle = (point) => Math.atan2(dot(v, subtract(point, center)), dot(u, subtract(point, center)));
        faces.set(face.map(point => vertices.indexOf(point)).join(','), face.sort((a, b) => angle(a) - angle(b)));
      }
    }
  });
  return [...faces.values()];
}

function circle(count, radius, z, offset = 0) {
  return Array.from({ length: count }, (_, i) => {
    const a = i / count * tau + offset;
    return [Math.cos(a) * radius, Math.sin(a) * radius, z];
  });
}

function percentileMesh() {
  const top = [0, 0, 1];
  const bottom = [0, 0, -1];
  const rings = Array.from({ length: 5 }, (_, i) => {
    const latitude = (i + 1) * Math.PI / 6;
    return circle(10, Math.sin(latitude), Math.cos(latitude), (i % 2) * Math.PI / 10);
  });
  const faces = [];
  for (let i = 0; i < 10; i++) {
    const j = (i + 1) % 10;
    faces.push([top, rings[0][i], rings[0][j]], [bottom, rings[4][j], rings[4][i]]);
    for (let ring = 0; ring < 4; ring++) {
      const a = rings[ring];
      const b = rings[ring + 1];
      if (ring % 2 === 0) faces.push([a[i], b[i], a[j]], [a[j], b[i], b[j]]);
      else faces.push([a[i], b[i], b[j]], [a[i], b[j], a[j]]);
    }
  }
  return faces;
}

function coinMesh() {
  const front = circle(56, 1, .044);
  const back = circle(56, 1, -.044);
  const sides = front.map((point, i) => {
    const j = (i + 1) % front.length;
    return [point, back[i], back[j], front[j]];
  });
  return [front, [...back].reverse(), ...sides];
}

function tenSidedMesh() {
  const antiprism = [...circle(5, 1, .46), ...circle(5, 1, -.46, Math.PI / 5)];
  const dual = hull(antiprism).map(face => {
    const n = normal(face);
    return n.map(value => value / dot(n, face[0]));
  });
  const radius = Math.max(...dual.map(point => Math.hypot(...point)));
  return hull(dual.map(point => point.map(value => value / radius)));
}

const shapes = {
  d4: hull([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(unit)),
  d6: hull(signs.flatMap(x => signs.flatMap(y => signs.map(z => unit([x, y, z]))))),
  d8: hull(signs.flatMap(s => [[s, 0, 0], [0, s, 0], [0, 0, s]])),
  d10: tenSidedMesh(),
  d20: hull(signs.flatMap(a => signs.flatMap(b => [[0, a, b * phi], [b * phi, 0, a], [a, b * phi, 0]])).map(unit)),
  d100: percentileMesh(),
  coin: coinMesh(),
};

const up = [0, 0, 1];
const down = [0, 0, -1];
const pitch = .75;
const cosine = Math.cos(pitch);
const sine = Math.sin(pitch);
const eye = [0, sine, cosine];
const light = unit([-.42, -.3, .88]);
const artworkRects = [[15, 9, 850, 850], [902, 11, 846, 846]];
const scale = (v, amount) => v.map(value => value * amount);
const add = (a, b) => a.map((value, index) => value + b[index]);
const orient = (axis, angle) => [...scale(axis, Math.sin(angle / 2)), Math.cos(angle / 2)];

function combine([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function rotate([x, y, z, w], v) {
  const axis = [x, y, z];
  const t = scale(cross(axis, v), 2);
  return add(v, add(scale(t, w), cross(axis, t)));
}

function align(from, to) {
  const cosine = dot(from, to);
  if (cosine < -.999999) {
    const axis = Math.abs(from[0]) < .9 ? [1, 0, 0] : [0, 1, 0];
    return orient(unit(cross(from, axis)), Math.PI);
  }
  return unit([...cross(from, to), 1 + cosine]);
}

function blend(start, target, portion) {
  // q and -q describe the same orientation. Take the shorter arc between them.
  const end = dot(start, target) < 0 ? scale(target, -1) : target;
  return unit(add(scale(start, 1 - portion), scale(end, portion)));
}

const meshes = Object.fromEntries(Object.entries(shapes).map(([kind, polygons]) => {
  const vertices = [...new Set(polygons.flat())];
  const indices = new Map(vertices.map((vertex, index) => [vertex, index]));
  const faces = polygons.map((points, index) => {
    const center = points[0].map((_, axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length);
    let outward = normal(points);
    if (dot(outward, center) < 0) outward = scale(outward, -1);
    const horizontal = Math.abs(outward[0]) < .85 ? [1, 0, 0] : [0, 1, 0];
    const right = unit(subtract(horizontal, scale(outward, dot(horizontal, outward))));
    const vertical = cross(outward, right);
    const clearance = Math.min(...points.map((point, i) => {
      const edge = subtract(points[(i + 1) % points.length], point);
      return Math.hypot(...cross(unit(edge), subtract(center, point)));
    }));
    return { index, center, outward, right, vertical, clearance, indices: points.map(point => indices.get(point)) };
  });
  return [kind, { vertices, faces }];
}));

function resultFace(kind, value) {
  if (kind === 'coin') return value === '反面' ? 1 : 0;
  return (value ?? 1) - 1;
}

function restingPose(kind, value) {
  const faces = meshes[kind].faces;
  const face = faces[resultFace(kind, value)];
  if (kind === 'd4') {
    // A tetrahedron sits on a different face, with the selected sloping face toward the viewer.
    const base = faces.find(item => item !== face);
    const tilted = align(base.outward, down);
    const [x, y] = rotate(tilted, face.outward);
    return combine(orient(up, Math.PI / 2 - Math.atan2(y, x) - .52), tilted);
  }
  const tilted = align(face.outward, up);
  const [x, y] = rotate(tilted, face.right);
  const yaw = (kind === 'coin' ? -.08 : .17) - Math.atan2(y, x);
  return combine(orient(up, yaw), tilted);
}

const project = ([x, y, z]) => [x, y * cosine - z * sine];

// Give each tetrahedron marking an upright baseline in its own resting orientation.
for (const face of meshes.d4.faces) {
  const pose = restingPose('d4', face.index + 1);
  const inverse = [-pose[0], -pose[1], -pose[2], pose[3]];
  const screenRight = unit(cross([0, cosine, -sine], rotate(pose, face.outward)));
  face.right = rotate(inverse, screenRight);
  face.vertical = cross(face.outward, face.right);
}

function facePath(g, points) {
  g.beginPath();
  points.forEach(([x, y], index) => index === 0 ? g.moveTo(x, y) : g.lineTo(x, y));
  g.closePath();
}

function drawObject(g, kind, x, groundY, radius, lift, pose, result, artwork) {
  const coin = kind === 'coin';
  const [hue, saturation] = palettes[kind] ?? [39, 87];
  const { vertices, faces } = meshes[kind];
  const rotated = vertices.map(point => rotate(pose, point));
  const elevation = lift - Math.min(...rotated.map(point => point[2]));
  const place = (point) => {
    const [px, py] = project(add(point, [0, 0, elevation]));
    return [x + px * radius, groundY + py * radius];
  };
  const projected = rotated.map(place);
  const visible = [];
  for (const face of faces) {
    const direction = rotate(pose, face.outward);
    const facing = dot(direction, eye);
    if (facing < .006) continue;
    const center = rotate(pose, face.center);
    visible.push({
      face, facing, center, depth: dot(center, eye), brightness: Math.max(0, dot(direction, light)),
    });
  }
  visible.sort((a, b) => a.depth - b.depth);
  for (const { face, facing, center, brightness } of visible) {
    const { index } = face;
    const points = face.indices.map(vertex => projected[vertex]);
    const side = coin && index > 1;
    const landed = !coin && result != null && index === resultFace(kind, result);
    const edgeTone = side && index % 2 === 0 ? 6 : 0;
    const low = (coin ? side ? 28 : 44 : 22) + brightness * 27 + (landed ? 9 : 0) + edgeTone;
    const ys = points.map(point => point[1]);
    const pigment = g.createLinearGradient(x - radius * .4, Math.min(...ys), x + radius * .45, Math.max(...ys));
    pigment.addColorStop(0, `hsl(${hue + (coin ? 5 : -9)} ${saturation}% ${low + 16}%)`);
    pigment.addColorStop(.58, `hsl(${hue} ${saturation}% ${low + 5}%)`);
    pigment.addColorStop(1, `hsl(${hue + (coin ? -7 : 12)} ${saturation}% ${low - 7}%)`);
    facePath(g, points);
    g.fillStyle = pigment;
    g.fill();
    g.strokeStyle = landed ? '#e5f7ffe0' : side ? 'rgba(68,35,8,.23)' : `hsla(${hue - 10}, 91%, 86%, ${.2 + brightness * .31})`;
    g.lineWidth = landed ? 1.4 : side || kind === 'd100' ? .65 : 1.05;
    g.stroke();
    if (side || (coin && !artwork) || (!coin && facing < .065)) continue;

    g.save();
    g.clip();
    const [ux, uy] = project(rotate(pose, face.right));
    const [vx, vy] = project(rotate(pose, face.vertical));
    g.transform(ux, uy, vx, vy, ...place(center));
    if (coin) {
      g.drawImage(artwork, ...artworkRects[index], -radius, -radius, radius * 2, radius * 2);
    } else {
      const value = String(index + 1);
      const size = radius * face.clearance * (value.length === 1 ? 1.66 : value.length === 2 ? 1.49 : 1.14);
      g.font = `750 ${size}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = '#001224b8';
      g.shadowBlur = Math.min(size * .14, 2.8);
      g.fillStyle = landed ? '#fff4cc' : '#f4fbff';
      g.fillText(value, 0, .04 * size);
      if (value === '6' || value === '9') {
        g.fillRect(-size * .24, size * .5, size * .48, Math.max(.5, size * .07));
      }
    }
    g.restore();
  }
}

function flight(coin, p) {
  let segment = p < .66 ? [0, .66, 1.52] : p < .84 ? [.66, .84, .32] : [.84, .95, .08];
  if (coin) segment = p < .61 ? [0, .61, 1.56] : p < .76 ? [.61, .76, .22] : [.76, .87, .055];
  const [start, end, height] = segment;
  if (p >= end) return 0;
  const t = (p - start) / (end - start);
  return height * 4 * t * (1 - t);
}

function throwPose(coin, start, finish, progress, direction) {
  const mix = Math.min(1, Math.max(0, (progress - .08) / (coin ? .68 : .78)));
  const base = blend(start, finish, mix * mix * (3 - 2 * mix));
  const spin = 1 - (1 - Math.min(1, progress / .86)) ** 2.12;
  const axis = coin ? unit([.18, direction, .08]) : unit([.78, direction * .65, .31]);
  const turning = combine(orient(axis, tau * (coin ? 3 : 2) * spin), base);
  const rock = Math.max(0, (progress - .78) / .22);
  const dampedTilt = (coin ? .22 : .18) * Math.sin(rock * tau * 1.5) * (1 - rock) ** 2;
  return combine(orient(unit([1, .36 * direction, 0]), dampedTilt), turning);
}

function makeStage(ctx, canvas, kind) {
  const g = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let position = .48;
  let nextPosition = .58;
  let pose = restingPose(kind);
  let lift = 0;
  let result = null;
  let artwork;

  function paint() {
    if (!g || !width || !height) return;
    g.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    g.clearRect(0, 0, width, height);
    const coin = kind === 'coin';
    if (coin && !artwork) return;
    const x = width * position;
    const radius = Math.min(height * (kind === 'd100' ? .23 : .22), width * .23, 86);
    const ground = height * .69;
    const opacity = .62 / (1 + lift * 1.65);
    g.save();
    g.translate(x + radius * .09, ground + radius * .06);
    g.scale(1, coin ? .68 : .43);
    const shadowRadius = radius * (1.19 + lift * .19);
    const shadow = g.createRadialGradient(0, 0, 0, 0, 0, shadowRadius);
    shadow.addColorStop(0, `rgba(0,5,16,${opacity})`);
    shadow.addColorStop(.6, `rgba(0,5,16,${opacity * .52})`);
    shadow.addColorStop(1, 'rgba(0,5,16,0)');
    g.fillStyle = shadow;
    g.fillRect(-shadowRadius, -shadowRadius, 2 * shadowRadius, 2 * shadowRadius);
    g.restore();
    drawObject(g, kind, x, ground, radius, lift, pose, result, artwork);
  }

  const observer = new ResizeObserver(() => {
    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    width = bounds.width;
    height = bounds.height;
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    paint();
  });
  observer.observe(canvas);
  ctx.own({ dispose: () => observer.disconnect() });

  return {
    setArtwork(bitmap) { artwork = bitmap; paint(); },
    choose(next) { kind = next; result = null; pose = restingPose(kind); paint(); },
    settle(value) { result = value; pose = restingPose(kind, value); lift = 0; paint(); },
    toss(value, duration) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
      const coin = kind === 'coin';
      const start = pose;
      const finish = restingPose(kind, value);
      const from = position;
      const to = nextPosition;
      const direction = Math.sign(to - from);
      nextPosition = direction > 0 ? .36 : .64;
      result = null;
      return new Promise(resolve => {
        const started = performance.now();
        const conclude = () => {
          ctx.signal.removeEventListener('abort', conclude);
          resolve();
        };
        ctx.signal.addEventListener('abort', conclude, { once: true });
        ctx.frame(() => {
          const progress = Math.min(1, (performance.now() - started) / (duration ?? (coin ? 1340 : 1480)));
          position = from + (to - from) * (1 - (1 - progress) ** 1.85);
          pose = throwPose(coin, start, finish, progress, direction);
          lift = flight(coin, progress);
          paint();
          if (progress < 1) return;
          conclude();
          return false;
        });
      });
    },
  };
}

function historyBox(ctx, identity) {
  const head = el('h3', null, '历史记录');
  const list = el('ol', 'qmg-history-list');
  const summary = el('p', 'qmg-history-message');
  const more = button(ctx, 'qmg-more', '加载更多', () => void load(true));
  const retry = button(ctx, 'qmg-more', '重新读取', () => void load());
  const box = el('aside', 'qmg-history');
  box.append(head, summary, list, more, retry);
  let game = 'dice';
  let request = 0;
  let offset = 0;

  function row(entry) {
    const item = el('li', 'qmg-history-row');
    const participants = entry.participants ?? (entry.game === 'flight' ? [
      { id: 'owner', name: '玩家 1', seat: entry.ownerSeat }, { id: 'bot', name: '人机 1', seat: entry.botSeat },
    ] : []);
    const value = entry.game === 'dice' ? `${entry.die.toUpperCase()} · ${entry.value} 点`
      : entry.game === 'coin' ? entry.face
      : entry.game === 'flight' ? `${participants.find(({ id }) => id === entry.winner)?.name ?? '胜者'}获胜`
      : verdict(entry.outcome, identity.botName);
    const when = new Date(entry.at);
    const time = el('time', null, new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(when));
    time.dateTime = entry.at;
    item.append(el('strong', null, value));
    if (entry.game === 'rps') item.append(el('span', 'qmg-history-hands', `主人 ${entry.player} · ${identity.botName} ${entry.bot}`));
    if (entry.game === 'flight') item.append(el('span', 'qmg-history-hands',
      [...participants.map(({ name, seat }) => `${name} ${flightSeatLabels[seat]}`), `${entry.turns} 次掷骰`].join(' · ')));
    item.append(time);
    return item;
  }

  async function load(append = false) {
    const current = ++request;
    more.hidden = true;
    retry.hidden = true;
    if (!append) {
      offset = 0;
      list.replaceChildren();
      summary.textContent = '正在读取…';
    }
    try {
      const result = await ctx.invoke('history', [game, offset]);
      if (current !== request || ctx.signal.aborted) return;
      list.append(...result.entries.map(row));
      offset += result.entries.length;
      summary.textContent = offset ? '' : '还没有游戏记录。';
      more.hidden = !result.hasMore;
    } catch {
      if (current !== request || ctx.signal.aborted) return;
      summary.textContent = '暂时读不到历史记录。';
      retry.hidden = false;
    }
  }

  return {
    node: box,
    select(next, suspended) {
      game = next;
      if (!suspended) { void load(); return; }
      request++;
      offset = 0;
      list.replaceChildren();
      summary.textContent = '落地后更新记录。';
      more.hidden = true;
      retry.hidden = true;
    },
    pause(changed) {
      if (changed !== game) return;
      request++;
      more.hidden = true;
      retry.hidden = true;
    },
    refresh(changed) { if (changed === game) void load(); },
  };
}

function tossGame(ctx, game, history) {
  const isDice = game === 'dice';
  let die = 'd20';
  const section = el('section', 'qmg-game');
  const title = el('h2', 'qmg-title', games[game]);
  const stage = el('div', `qmg-stage qmg-stage-${game}`);
  const canvas = el('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const status = el('div', 'qmg-result', isDice ? 'D20' : '准备抛硬币');
  status.setAttribute('role', 'status');
  stage.append(canvas, status);
  const controls = el('div', 'qmg-controls');
  const selectors = el('div', 'qmg-dice-options');
  selectors.setAttribute('role', 'group');
  selectors.setAttribute('aria-label', '骰子类型');
  const artist = makeStage(ctx, canvas, isDice ? die : 'coin');
  let artworkReady = isDice;
  let artworkLoading = false;
  let tossing = false;
  const diceButtons = isDice ? dice.map(type => {
    const choice = button(ctx, 'qmg-die-choice', type, () => {
      die = type;
      artist.choose(type);
      status.textContent = type.toUpperCase();
      status.classList.remove('qmg-result-settled');
      for (const item of diceButtons) item.setAttribute('aria-pressed', String(item === choice));
    });
    choice.setAttribute('aria-pressed', String(type === die));
    return choice;
  }) : [];
  selectors.append(...diceButtons);
  const launch = button(ctx, 'qmg-action', isDice ? '投掷' : '抛出硬币', () => {
    if (artworkReady) void toss();
    else void loadArtwork();
  });
  if (isDice) controls.append(selectors);
  controls.append(launch);
  section.append(title, stage, controls);

  async function loadArtwork() {
    if (artworkReady || artworkLoading) return;
    artworkLoading = true;
    launch.disabled = true;
    status.textContent = '正在加载硬币图案…';
    try {
      const blob = await ctx.invokeBinary('coinArtwork');
      const bitmap = await createImageBitmap(blob);
      if (ctx.signal.aborted) { bitmap.close(); return; }
      ctx.own({ dispose: () => bitmap.close() });
      artist.setArtwork(bitmap);
      artworkReady = true;
      status.textContent = '准备抛硬币';
      launch.textContent = '抛出硬币';
    } catch {
      if (ctx.signal.aborted) return;
      status.textContent = '硬币图案加载失败。';
      launch.textContent = '重试加载';
    } finally {
      artworkLoading = false;
      launch.disabled = false;
    }
  }

  async function toss() {
    tossing = true;
    launch.disabled = true;
    for (const choice of diceButtons) choice.disabled = true;
    history.pause(game);
    status.textContent = '准备投掷…';
    status.classList.remove('qmg-result-settled');
    try {
      const entry = await ctx.invoke(isDice ? 'rollDie' : 'flipCoin', isDice ? [die] : []);
      if (ctx.signal.aborted) return;
      const value = isDice ? entry.value : entry.face;
      status.textContent = isDice ? '骰子在空中…' : '硬币在空中…';
      await artist.toss(value);
      if (ctx.signal.aborted) return;
      artist.settle(value);
      status.textContent = isDice ? `${entry.value} 点` : entry.face;
      status.classList.add('qmg-result-settled');
      history.refresh(game);
    } catch {
      if (ctx.signal.aborted) return;
      artist.settle(null);
      status.textContent = '结果暂时读不到，请再试一次。';
      history.refresh(game);
    } finally {
      tossing = false;
      launch.disabled = false;
      for (const choice of diceButtons) choice.disabled = false;
    }
  }
  return { node: section, enter() { void loadArtwork(); }, get tossing() { return tossing; } };
}

function rpsGame(ctx, history, identity) {
  const pane = el('section', 'qmg-game');
  const board = el('div', 'qmg-rps-board');
  const status = el('p', 'qmg-rps-status');
  status.setAttribute('role', 'status');
  const cards = ['主人', 'Bot'].map(name => {
    const card = el('div', 'qmg-hand-card');
    const hand = el('div', 'qmg-hand-symbol', '?');
    hand.setAttribute('aria-hidden', 'true');
    const note = el('span', 'qmg-hand-note');
    const title = el('strong', 'qmg-player', name);
    card.append(title, hand, note);
    return { card, hand, note, title };
  });
  board.append(cards[0].card, el('span', 'qmg-vs', 'VS'), cards[1].card);
  const controls = el('div', 'qmg-controls qmg-rps-controls');
  const actionRow = el('div', 'qmg-throw-options');
  const choices = Object.keys(hands).map(move => {
    const btn = button(ctx, 'qmg-move', move, () => void resolveRound(move));
    btn.value = move;
    const icon = el('span', 'qmg-move-icon', hands[move]);
    icon.setAttribute('aria-hidden', 'true');
    btn.prepend(icon);
    btn.disabled = true;
    return btn;
  });
  actionRow.append(...choices);
  const again = button(ctx, 'qmg-action', '再来一局', () => void prepare());
  again.hidden = true;
  controls.append(actionRow, again);
  pane.append(el('h2', 'qmg-title', '主人猜拳'), board, status, controls);

  let roundId = null;
  let selected = null;
  let state = 'new';

  function showHands(player, bot, botNote) {
    for (const [i, move] of [player, bot].entries()) {
      cards[i].hand.textContent = hands[move] ?? '?';
      cards[i].note.textContent = move ?? (i === 0 ? '等待出招' : botNote);
      cards[i].card.classList.toggle('qmg-hand-revealed', !!move);
    }
  }

  async function prepare() {
    state = 'preparing';
    roundId = null;
    selected = null;
    for (const choice of choices) choice.disabled = true;
    again.hidden = true;
    showHands(null, null, '正在出招');
    cards[1].title.textContent = identity.botName;
    status.textContent = `${identity.botName}正在选动作…`;
    try {
      const round = await ctx.invoke('prepareRps');
      if (ctx.signal.aborted) return;
      roundId = round.roundId;
      state = 'ready';
      showHands(null, null, '出招已锁定');
      status.textContent = `${identity.botName}准备好了，轮到你出招。`;
      for (const choice of choices) choice.disabled = false;
    } catch {
      if (ctx.signal.aborted) return;
      state = 'error';
      showHands(null, null, '等待开局');
      status.textContent = '暂时开不了局，请再试一次。';
      again.textContent = '重新开局';
      again.hidden = false;
    }
  }

  async function resolveRound(move) {
    if (!roundId || state !== 'ready' || (selected && selected !== move)) return;
    selected = move;
    state = 'revealing';
    again.hidden = true;
    for (const choice of choices) choice.disabled = true;
    status.textContent = '双方已出招，正在揭晓…';
    try {
      const entry = await ctx.invoke('resolveRps', [roundId, move]);
      if (ctx.signal.aborted) return;
      state = 'complete';
      showHands(entry.player, entry.bot);
      status.textContent = verdict(entry.outcome, identity.botName);
      again.textContent = '再来一局';
      again.hidden = false;
      history.refresh('rps');
    } catch {
      if (ctx.signal.aborted) return;
      state = 'ready';
      status.textContent = '结果暂时读不到。可以重试刚才的出招，或重新开局。';
      for (const choice of choices) choice.disabled = choice.value !== selected;
      again.textContent = '重新开局';
      again.hidden = false;
    }
  }

  return { node: pane, identityChanged() { cards[1].title.textContent = identity.botName; }, enter() { if (state === 'new') void prepare(); } };
}

const flightBoardSeats = [
  { name: '红', tone: '#fb806f', ink: '#512321', dark: '#6a3438', hangar: [9.23, .36], home: i => [7, 13 - i] },
  { name: '绿', tone: '#74d6a0', ink: '#123f31', dark: '#285744', hangar: [.37, .36], home: i => [1 + i, 7] },
  { name: '蓝', tone: '#77bdf5', ink: '#1a3856', dark: '#284c6e', hangar: [.37, 9.25], home: i => [7, 1 + i] },
  { name: '黄', tone: '#f6cc70', ink: '#503916', dark: '#5c4830', hangar: [9.23, 9.25], home: i => [13 - i, 7] },
];

const flightTrack = [
  [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
  [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8], [0, 7], [0, 6],
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
  [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [7, 0], [8, 0],
  [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
  [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6], [14, 7], [14, 8],
  [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
  [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14], [7, 14], [6, 14],
];

const flightBoardSize = 16.2;
const flightBoardInset = .6;
const flightHome = 56;

function flightBoardSpot(seat, progress, plane) {
  if (progress < 0) {
    const [x, y] = flightBoardSeats[seat].hangar;
    return { x: x + 1.82 + 1.64 * (plane % 2), y: y + 2.36 + 1.44 * Math.floor(plane / 2) };
  }
  const [row, col] = progress < 51 ? flightTrack[(seat * 13 + progress) % 52] : flightBoardSeats[seat].home(progress - 51);
  return { x: col + .5, y: row + .5 };
}

function flightBoardShape(g, x, y, width, height, radius, fill, stroke, line = .035) {
  g.beginPath();
  g.roundRect(x, y, width, height, radius);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = line; g.stroke(); }
}

function flightBoardCircle(g, x, y, radius, fill, stroke, line = .04) {
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = line; g.stroke(); }
}

function flightBoardText(g, value, x, y, size, fill, weight = 650, align = 'center') {
  g.font = `${weight} ${size}px system-ui, 'Microsoft YaHei UI', sans-serif`;
  g.fillStyle = fill;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(value, x, y);
}

function flightBoardPolygon(g, points, fill) {
  g.beginPath();
  g.moveTo(...points[0]);
  for (const point of points.slice(1)) g.lineTo(...point);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

function flightBoardPlane(g, x, y, radius, angle, fill) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(radius, radius);
  flightBoardPolygon(g, [
    [0, -1.03], [.21, -.75], [.21, -.33], [.97, .2], [.97, .47], [.2, .28],
    [.2, .67], [.45, .85], [.45, 1.01], [0, .9], [-.45, 1.01], [-.45, .85], [-.2, .67],
    [-.2, .28], [-.97, .47], [-.97, .2], [-.21, -.33], [-.21, -.75],
  ], fill);
  g.restore();
}

function flightBoardHangar(g, seat, label) {
  const [x, y] = seat.hangar;
  const width = 5.4;
  const height = 5.4;
  flightBoardShape(g, x, y, width, height, .48, label ? seat.dark : '#192b3d', label ? `${seat.tone}aa` : `${seat.tone}59`, .047);
  flightBoardShape(g, x + .17, y + .17, width - .34, height - .34, .33, null, `${seat.tone}1c`);
  flightBoardShape(g, x + .33, y + .36, width - .66, 1.02, .25, label ? '#112031a8' : '#132230');
  flightBoardCircle(g, x + .72, y + .87, .12, seat.tone);
  flightBoardText(g, `${seat.name}色`, x + 1, y + .89, .40, label ? '#f1f9ff' : '#aec0d0', 720, 'left');
  flightBoardText(g, label ?? '空位', x + 4.75, y + .89, .36, label ? seat.tone : '#a1b3c3', 670, 'right');

  for (let piece = 0; piece < 4; piece++) {
    const bayX = x + 1.82 + 1.64 * (piece % 2);
    const bayY = y + 2.36 + 1.44 * Math.floor(piece / 2);
    flightBoardCircle(g, bayX, bayY, .57, '#13213280', `${seat.tone}${label ? '63' : '38'}`);
    flightBoardPlane(g, bayX, bayY, .21, 0, `${seat.tone}${label ? '7d' : '41'}`);
  }

  g.strokeStyle = `${seat.tone}3b`;
  g.lineWidth = .055;
  g.lineCap = 'round';
  g.setLineDash([.17, .14]);
  g.beginPath();
  g.moveTo(x + .55, y + 4.8);
  g.lineTo(x + 4.85, y + 4.8);
  g.stroke();
  g.setLineDash([]);
}

function flightBoardTrack(g) {
  // A continuous backing keeps the four diagonal joins readable as a single loop.
  g.beginPath();
  flightTrack.forEach(([row, col], i) => i ? g.lineTo(col + .5, row + .5) : g.moveTo(col + .5, row + .5));
  g.closePath();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = .34;
  g.strokeStyle = '#526b83';
  g.stroke();

  const arrows = [-Math.PI / 2, Math.PI, Math.PI / 2, 0];
  flightTrack.forEach(([row, col], i) => {
    const seat = flightBoardSeats[i % 4];
    const start = i % 13 === 0;
    flightBoardShape(g, col + .063, row + .063, .874, .874, .17, start ? seat.tone : `${seat.tone}ba`, start ? '#f9fcff' : '#122034', start ? .078 : .036);
    if (start) flightBoardPlane(g, col + .5, row + .5, .225, arrows[i / 13], seat.ink);
    else flightBoardCircle(g, col + .5, row + .5, .057, `${seat.ink}92`);
  });

  for (const seat of flightBoardSeats) {
    for (let step = 0; step < 6; step++) {
      const [row, col] = seat.home(step);
      const arrival = step === 5;
      flightBoardShape(g, col + .067, row + .067, .866, .866, .14, arrival ? seat.tone : seat.dark, `${seat.tone}${arrival ? 'ff' : 'aa'}`, arrival ? .062 : .043);
      if (arrival) {
        flightBoardCircle(g, col + .5, row + .5, .236, null, `${seat.ink}b0`, .048);
        flightBoardCircle(g, col + .5, row + .5, .083, seat.ink);
      } else {
        const [nextRow, nextCol] = seat.home(step + 1);
        const dx = nextCol - col;
        const dy = nextRow - row;
        const x = col + .5;
        const y = row + .5;
        flightBoardPolygon(g, [[x + dx * .15, y + dy * .15], [x - dx * .08 - dy * .10, y - dy * .08 + dx * .10], [x - dx * .08 + dy * .10, y - dy * .08 - dx * .10]], `${seat.tone}cc`);
      }
    }
  }

  flightBoardShape(g, 6.98, 6.98, 1.04, 1.04, .26, '#d2e7f5', '#ffffff', .047);
  flightBoardPlane(g, 7.5, 7.5, .29, Math.PI / 4, '#293d54');
}

function flightBoardToken(g, token, hover) {
  const { x, y, radius, seat, piece, legal, progress, flying, opacity = 1 } = token;
  const color = flightBoardSeats[seat];
  g.save();
  g.globalAlpha = opacity;
  if (legal) {
    flightBoardCircle(g, x, y, radius + (hover ? .19 : .12), '#ffffff28', hover ? '#ffffff' : '#fff3ab', hover ? .084 : .064);
  }
  flightBoardCircle(g, x + .035, y + radius * .19, radius, '#08111d90');
  flightBoardCircle(g, x, y, radius, color.tone, flying ? '#fff5c7' : '#fafdff', flying ? .078 : .052);
  flightBoardCircle(g, x, y, radius * .76, color.dark, `${color.ink}54`, .022);
  if (progress === flightHome && !flying) {
    g.beginPath();
    g.strokeStyle = '#fbffff';
    g.lineWidth = radius * .16;
    g.lineCap = 'round';
    g.moveTo(x - radius * .37, y - radius * .01);
    g.lineTo(x - radius * .10, y + radius * .24);
    g.lineTo(x + radius * .37, y - radius * .29);
    g.stroke();
  } else {
    flightBoardText(g, String(piece + 1), x, y + radius * .04, radius * 1.23, '#f5fbff', 800);
  }
  g.restore();
}

function flightBoardMotion(state) {
  return (state?.participants ?? []).flatMap(({ id: actor, seat }) => {
    return (state.planes?.[actor] ?? []).map((progress, piece) => ({
      actor, seat, piece, progress, ...flightBoardSpot(seat, progress, piece),
      legal: actor === state.turn && Boolean(state.legal?.includes(piece)),
    }));
  });
}

function flightBoardArrange(tokens) {
  const groups = new Map();
  for (const token of tokens) {
    const key = `${token.x},${token.y}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(token);
  }
  for (const group of groups.values()) {
    const size = group.length;
    group.forEach((token, i) => {
      if (size > 1) {
        const angle = (i / size - .125) * Math.PI * 2;
        token.x += Math.cos(angle) * (size === 2 ? .24 : .27);
        token.y += Math.sin(angle) * (size === 2 ? .24 : .27);
      }
      token.radius = size > 1 ? (size === 2 ? .216 : .173) : token.progress < 0 ? .45 : .345;
    });
  }
  return tokens;
}

function flightBoardFlightPath(seat, piece, action, from, to) {
  const first = flightBoardSpot(seat, from, piece);
  const hops = [];
  let previous = first;
  const push = (progress, jump, duration) => {
    const end = flightBoardSpot(seat, progress, piece);
    hops.push({ from: previous, to: end, jump, duration });
    previous = end;
  };
  if (from < 0) {
    push(to, .72, 390);
  } else {
    const landing = action.landed ?? to;
    if (Number.isInteger(action.roll) && action.roll > 0 && action.roll <= 6) {
      for (let step = 1; step <= action.roll; step++) {
        const pace = from + step;
        push(pace > flightHome ? 2 * flightHome - pace : pace, .105, 63);
      }
    } else if (landing !== from) {
      push(landing, .22, 230);
    }
    if (landing !== to) push(to, .63, 320);
  }
  return { hops, duration: hops.reduce((sum, hop) => sum + hop.duration, 0) };
}

function flightBoardHop(hop, t) {
  const easing = t * t * (3 - 2 * t);
  return {
    x: hop.from.x + (hop.to.x - hop.from.x) * easing,
    y: hop.from.y + (hop.to.y - hop.from.y) * easing - Math.sin(t * Math.PI) * hop.jump,
  };
}

function makeFlightBoard(ctx, onPlaneClick) {
  const node = el('section', 'qmg-flight-board');
  const canvas = el('canvas', 'qmg-flight-board-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '飞行棋棋盘');
  node.append(canvas);
  const g = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let hitTargets = [];
  let hovered = null;
  let state = null;
  let preview = null;
  let motion = null;
  let size = 0;

  function paint() {
    if (!g || !size) return;
    const scale = canvas.width / flightBoardSize;
    g.setTransform(scale, 0, 0, scale, flightBoardInset * scale, flightBoardInset * scale);
    g.clearRect(-flightBoardInset, -flightBoardInset, flightBoardSize, flightBoardSize);
    const background = g.createLinearGradient(0, 0, 15, 15);
    background.addColorStop(0, '#24374d');
    background.addColorStop(1, '#101c2c');
    flightBoardShape(g, -.56, -.56, 16.12, 16.12, .64, background, '#435b75', .052);
    flightBoardShape(g, -.24, -.24, 15.48, 15.48, .47, null, '#66829a31');
    const seats = state ?? preview;
    for (const [id, seat] of flightBoardSeats.entries()) {
      flightBoardHangar(g, seat, seats?.participants.find(player => player.seat === id)?.name);
    }
    flightBoardTrack(g);

    const tokens = flightBoardArrange(flightBoardMotion(state));
    const movingTokens = [];
    for (const token of tokens) {
      const moving = motion?.get(`${token.actor}:${token.piece}`);
      if (moving) movingTokens.push({ ...token, ...moving, legal: false, radius: .37, flying: true });
      else flightBoardToken(g, token, !motion && token.legal && token.piece === hovered);
    }
    for (const token of movingTokens) flightBoardToken(g, token, false);
    hitTargets = motion ? [] : tokens.filter(token => token.legal);
  }

  function resize() {
    size = canvas.getBoundingClientRect().width;
    if (!size) return;
    const pixels = Math.max(1, Math.round(size * Math.min(window.devicePixelRatio || 1, 2)));
    if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
    paint();
  }

  function update(next, lobby) {
    state = next;
    preview = lobby;
    motion = null;
    hovered = null;
    canvas.style.cursor = '';
    const seats = next ?? lobby;
    const occupants = (seats?.participants ?? []).map(({ seat, name }) => `${name}${flightSeatLabels[seat]}`);
    canvas.setAttribute('aria-label', ['飞行棋棋盘', ...occupants, ...(next?.legal?.length ? ['可点击高亮棋子'] : [])].join('，'));
    paint();
  }

  function hit(event) {
    const bounds = canvas.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * flightBoardSize - flightBoardInset;
    const y = (event.clientY - bounds.top) / bounds.height * flightBoardSize - flightBoardInset;
    let best = null;
    let distance = Infinity;
    for (const token of hitTargets) {
      const d = Math.hypot(token.x - x, token.y - y);
      if (d < distance && d <= Math.max(.31, token.radius + .09)) {
        best = token.piece;
        distance = d;
      }
    }
    return best;
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  ctx.own({ dispose: () => observer.disconnect() });
  canvas.addEventListener('pointermove', event => {
    const piece = hit(event);
    if (piece === hovered) return;
    hovered = piece;
    canvas.style.cursor = piece == null ? '' : 'pointer';
    paint();
  }, { signal: ctx.signal });
  canvas.addEventListener('pointerleave', () => {
    hovered = null;
    canvas.style.cursor = '';
    paint();
  }, { signal: ctx.signal });
  canvas.addEventListener('click', event => {
    const piece = hit(event);
    if (piece != null) onPlaneClick?.(piece);
  }, { signal: ctx.signal });

  function animate(before, after, action = after?.lastAction) {
    const { actor, piece } = action ?? {};
    const from = before?.planes?.[actor]?.[piece];
    const to = after?.planes?.[actor]?.[piece];
    if (ctx.signal.aborted || reduced.matches || from == null || to == null || !flightPlayer(before, actor)) {
      update(after);
      return Promise.resolve();
    }
    update({ ...before, legal: [] });
    const seat = flightPlayer(before, actor).seat;
    const path = flightBoardFlightPath(seat, piece, action, from, to);
    const captures = action.captured ?? [];
    const duration = path.duration + (captures.length ? 310 : 90);
    const flightStarted = performance.now();
    motion = new Map();
    paint();
    return new Promise(resolve => {
      const finish = () => {
        ctx.signal.removeEventListener('abort', finish);
        if (!ctx.signal.aborted) update(after);
        resolve();
      };
      ctx.signal.addEventListener('abort', finish, { once: true });
      ctx.frame(() => {
        let elapsed = performance.now() - flightStarted;
        if (elapsed >= duration) { finish(); return false; }
        const captureProgress = Math.max(0, (elapsed - path.duration) / Math.max(1, duration - path.duration));
        let location = flightBoardSpot(seat, to, piece);
        for (const hop of path.hops) {
          if (elapsed <= hop.duration) { location = flightBoardHop(hop, elapsed / hop.duration); break; }
          elapsed -= hop.duration;
        }
        motion.set(`${actor}:${piece}`, location);
        if (captureProgress) {
          for (const { actor: opponent, piece: captured } of captures) {
            const opponentSeat = flightPlayer(before, opponent).seat;
            const end = flightBoardSpot(opponentSeat, -1, captured);
            const start = flightBoardSpot(opponentSeat, before.planes[opponent][captured], captured);
            motion.set(`${opponent}:${captured}`, { ...flightBoardHop({ from: start, to: end, jump: .40 }, captureProgress), opacity: .76 });
          }
        }
        paint();
      });
    });
  }

  return { node, update, animate };
}

function flightActionLabel(action, state) {
  if (!action) return '';
  const who = flightPlayer(state, action.actor)?.name ?? '选手';
  const header = `${who}掷出 ${action.roll} 点`;
  if (action.piece == null) return `${header}，没有可移动的飞机。`;
  const plane = `${action.piece + 1} 号机`;
  const movement = action.from === -1 ? '起飞'
    : action.to === 56 ? '抵达终点'
    : action.landed !== action.to ? '跳到下一同色格' : '前进';
  const capture = action.captured.length ? `，撞回 ${action.captured.length} 架对手机` : '';
  return `${header}，${plane}${movement}${capture}。`;
}

function flightGame(ctx, history, identity) {
  const pane = el('section', 'qmg-game qmg-flight-game');
  const layout = el('div', 'qmg-flight-layout');
  const board = makeFlightBoard(ctx, choosePlane);
  const rail = el('div', 'qmg-flight-rail');
  const setup = el('div', 'qmg-flight-setup');
  const play = el('div', 'qmg-flight-play');
  const status = el('p', 'qmg-flight-status');
  status.setAttribute('role', 'status');
  const notice = el('p', 'qmg-flight-notice');
  notice.setAttribute('role', 'alert');
  const lastAction = el('p', 'qmg-flight-last');
  const score = el('div', 'qmg-flight-score');
  const seats = ['player', null, 'bot', null];
  let match = null;
  let ready = false;
  let visible = false;
  let busy = false;
  let confirming = false;
  let choosing = false;
  let motionText = '';
  let pollTimer;

  const seatSetup = flightSeatLabels.map((color, seat) => {
    const row = el('label', 'qmg-flight-seat-row');
    row.dataset.seat = String(seat);
    const select = el('select', 'qmg-flight-seat');
    const options = [['', '空位'], ...Object.entries(flightRoleLabels)].map(([role, title]) => {
      const option = el('option', null, title);
      option.value = role;
      return option;
    });
    select.append(...options);
    select.addEventListener('change', () => {
      seats[seat] = select.value || null;
      render();
    }, { signal: ctx.signal });
    row.append(el('span', null, color), select);
    setup.append(row);
    return { select, bot: options.find(option => option.value === 'bot') };
  });

  const start = button(ctx, 'qmg-action', '开始对局', () => void command('flightStart', [[...seats]]));
  const reload = button(ctx, 'qmg-more', '重新读取', () => void sync());
  const loading = el('p', 'qmg-flight-last', '正在读取对局…');
  setup.append(start, loading, reload);

  const diceWell = el('div', 'qmg-flight-die');
  const diceCanvas = el('canvas');
  diceCanvas.setAttribute('aria-hidden', 'true');
  const dieText = el('span', 'qmg-flight-die-value', 'D6');
  const artist = makeStage(ctx, diceCanvas, 'd6');
  diceWell.append(diceCanvas, dieText);
  const movement = el('div', 'qmg-flight-moves');
  const selection = Array.from({ length: 4 }, (_, plane) => {
    const choice = button(ctx, 'qmg-flight-plane', `${plane + 1} 号机`, () => choosePlane(plane));
    choice.dataset.plane = String(plane);
    return choice;
  });
  movement.append(...selection);
  const roll = button(ctx, 'qmg-action', '掷骰子', () => {
    if (mayRoll()) void command('flightRoll', [match.id, match.rev]);
  });
  const again = button(ctx, 'qmg-action', '再来一局', () => {
    choosing = true;
    motionText = '';
    clearNotice();
    render();
  });
  const end = button(ctx, 'qmg-more', '结束本局', () => void abandon());
  const wake = button(ctx, 'qmg-more', '提醒 Bot 行动', () => void command('flightWakeBot', [match.id, match.rev]));
  play.append(score, status, diceWell, lastAction, roll, movement, wake, again, end);
  rail.append(setup, play, notice);

  const rules = el('details', 'qmg-flight-rules');
  rules.append(el('summary', null, '飞行棋规则'));
  const ruleList = el('ul');
  for (const rule of [
    '2–4 个座位，可选玩家、当前 Bot 或人机。有玩家时由第一位玩家先手。掷出 1 或 6 可起飞，掷出 6 可再掷。',
    '落在己方同色的外圈格，向前跳到下一同色格。最终落点有对方飞机，就把它们送回机库。',
    '进终点需要正好掷到剩余格数，多出的格数倒退。先让四架飞机到达终点的人获胜。',
  ]) ruleList.append(el('li', null, rule));
  rules.append(ruleList);
  layout.append(board.node, rail);
  pane.append(el('h2', 'qmg-title', '飞行棋'), layout, rules);

  function clearNotice() { notice.textContent = ''; }

  function lobby() {
    const counts = { player: 0, cpu: 0 };
    return { participants: seats.flatMap((role, seat) => role ? [{
      seat, name: role === 'bot' ? identity.botName : `${flightRoleLabels[role]} ${++counts[role]}`,
    }] : []) };
  }

  function mayRoll() {
    return match?.status === 'playing' && flightPlayer(match, match.turn)?.role === 'player' && match.roll == null && !busy && !confirming;
  }

  function choosePlane(plane) {
    if (busy || confirming || flightPlayer(match, match?.turn)?.role !== 'player' || !match.legal.includes(plane)) return;
    void command('flightMove', [match.id, match.rev, plane]);
  }

  function scoreRow(player, planes, current) {
    const row = el('div', 'qmg-flight-score-row');
    row.dataset.seat = String(player.seat);
    if (current) row.classList.add('qmg-flight-current');
    const who = player.role === 'bot' ? `${player.name}（Bot）` : player.name;
    const name = el('span', 'qmg-flight-score-name', `${who} · ${flightSeatLabels[player.seat]}`);
    const done = planes.filter(plane => plane === 56).length;
    const count = el('span', 'qmg-flight-count', `${done}/4 到达`);
    row.append(name, count);
    return row;
  }

  function render() {
    const preparing = !match || choosing;
    setup.hidden = !preparing;
    play.hidden = preparing;
    start.disabled = !ready || busy || seats.filter(Boolean).length < 2;
    reload.hidden = ready || busy;
    loading.hidden = ready || !busy;
    for (const [seat, { select, bot }] of seatSetup.entries()) {
      select.value = seats[seat] ?? '';
      select.disabled = busy;
      bot.textContent = `Bot · ${identity.botName}`;
      bot.disabled = seats.includes('bot') && seats[seat] !== 'bot';
    }
    if (preparing) {
      board.update(null, lobby());
      return;
    }
    const actor = flightPlayer(match, match.turn);
    const isPlayer = actor.role === 'player';
    const legal = !busy && !confirming && isPlayer ? match.legal : [];
    board.update({ ...match, legal });
    const finished = match.status === 'finished';
    score.replaceChildren(...match.participants.map(player => scoreRow(player, match.planes[player.id], !finished && player === actor)));
    status.textContent = motionText || (finished ? `${flightPlayer(match, match.winner)?.name}获胜！`
      : match.roll != null ? `${actor.name}掷出 ${match.roll} 点，选择飞机` : `轮到${actor.name}掷骰`);
    lastAction.textContent = flightActionLabel(match.lastAction, match);
    roll.disabled = !mayRoll();
    roll.hidden = finished || !isPlayer || match.roll != null;
    movement.hidden = finished || !isPlayer || match.roll == null;
    for (const [index, choice] of selection.entries()) {
      choice.disabled = !legal.includes(index);
      choice.textContent = `${index + 1} 号机${match.planes[actor.id][index] === -1 && legal.includes(index) ? '起飞' : ''}`;
    }
    again.hidden = !finished;
    end.hidden = finished;
    end.disabled = busy || confirming;
    wake.hidden = finished || actor.role !== 'bot';
    wake.disabled = busy || confirming;
  }

  function setMatch(next) {
    if (next && next.id !== match?.id) {
      seats.fill(null);
      for (const { seat, role } of next.participants) seats[seat] = role;
    }
    match = next;
    ready = true;
    const value = next?.roll ?? next?.lastAction?.roll ?? null;
    dieText.textContent = value == null ? 'D6' : `${value} 点`;
    artist.settle(value);
  }

  function cancelPoll() {
    pollTimer?.dispose();
    pollTimer = undefined;
  }

  function queuePoll() {
    cancelPoll();
    if (!visible || busy || confirming || match?.status !== 'playing') return;
    pollTimer = ctx.timeout(() => { void sync(true); }, 650);
  }

  async function sync(poll = false) {
    if (busy || confirming || (poll && !visible)) return;
    cancelPoll();
    busy = true;
    let changed = !poll;
    if (!poll) { clearNotice(); render(); }
    try {
      const next = await ctx.invoke('flightState');
      changed = !poll || next?.id !== match?.id || next?.rev !== match?.rev;
      if (!ctx.signal.aborted && changed) await accept(next, poll);
    } catch {
      if (!poll && !ctx.signal.aborted) notice.textContent = '读取对局失败，请再试一次。';
    } finally {
      busy = false;
      motionText = '';
      if (!ctx.signal.aborted) {
        if (changed) render();
        queuePoll();
      }
    }
  }

  async function command(method, args) {
    if (busy || confirming || !ready) return;
    cancelPoll();
    busy = true;
    clearNotice();
    const throwing = method === 'flightRoll';
    motionText = throwing ? `${flightPlayer(match, match.turn).name}正在掷骰…` : '';
    if (throwing) dieText.textContent = '掷骰中';
    render();
    try {
      const next = await ctx.invoke(method, args);
      if (ctx.signal.aborted) return;
      choosing = false;
      await accept(next, true);
    } catch (error) {
      if (ctx.signal.aborted) return;
      const latest = await ctx.invoke('flightState').catch(() => undefined);
      if (ctx.signal.aborted) return;
      if (latest !== undefined) {
        choosing = false;
        setMatch(latest);
      }
      notice.replaceChildren(el('span', null, `${error.message || '操作失败。'}`),
        button(ctx, 'qmg-more', '重新读取', () => void sync()));
    } finally {
      busy = false;
      motionText = '';
      if (!ctx.signal.aborted) { render(); queuePoll(); }
    }
  }

  async function accept(next, animate) {
    const previous = match;
    if (animate && visible && next && previous?.id === next.id && next.rev === previous.rev + 1) {
      if (previous.roll == null) {
        const value = next.roll ?? next.lastAction?.roll;
        if (value != null) await artist.toss(value, 780);
      }
      if (!ctx.signal.aborted && next.turns > previous.turns && next.lastAction?.piece != null) {
        status.textContent = flightActionLabel(next.lastAction, next);
        await board.animate(previous, next, next.lastAction);
      }
    }
    if (ctx.signal.aborted) return;
    setMatch(next);
    if (next?.status === 'finished' && previous?.status !== 'finished') history.refresh('flight');
  }

  async function abandon() {
    if (busy || confirming || match?.status !== 'playing') return;
    cancelPoll();
    confirming = true;
    render();
    const accepted = await ctx.ui.confirm({ title: '结束这局飞行棋？', body: '结束后可以重新选座位开局。', danger: true });
    confirming = false;
    if (ctx.signal.aborted) return;
    if (accepted) await command('flightEnd', [match.id, match.rev]);
    else { render(); queuePoll(); }
  }

  return {
    node: pane,
    identityChanged: render,
    enter() {
      if (visible) return;
      visible = true;
      if (choosing) render();
      else void sync();
      queuePoll();
    },
    leave() { visible = false; cancelPoll(); },
  };
}

function mount(ctx) {
  const app = el('div', 'qmg-app');
  const nav = el('nav', 'qmg-nav');
  nav.setAttribute('aria-label', '小游戏');
  const grid = el('div', 'qmg-layout');
  const playArea = el('div', 'qmg-play-area');
  const identity = { botName: 'Bot' };
  const history = historyBox(ctx, identity);
  const views = {
    dice: tossGame(ctx, 'dice', history), coin: tossGame(ctx, 'coin', history),
    rps: rpsGame(ctx, history, identity), flight: flightGame(ctx, history, identity),
    tabletop: tabletopGame(ctx), handoff: handoffGame(ctx),
  };
  const tabs = Object.keys(games).map(game => {
    const tab = button(ctx, 'qmg-tab', games[game], () => select(game));
    tab.dataset.game = game;
    return tab;
  });

  function select(game) {
    tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.game === game)));
    for (const [key, view] of Object.entries(views)) {
      view.node.hidden = key !== game;
      if (key !== game) view.leave?.();
    }
    views[game].enter?.();
    const fullWidth = game === 'tabletop' || game === 'handoff';
    history.node.hidden = fullWidth;
    grid.classList.toggle('qmg-layout-tabletop', game === 'tabletop');
    grid.classList.toggle('qmg-layout-handoff', game === 'handoff');
    if (!fullWidth) history.select(game, views[game].tossing);
  }

  nav.append(...tabs);
  for (const view of Object.values(views)) playArea.append(view.node);
  grid.append(playArea, history.node);
  app.append(nav, grid);
  ctx.root.append(app);
  void ctx.invoke('gameInfo').then(({ botName }) => {
    if (ctx.signal.aborted) return;
    identity.botName = botName;
    for (const view of Object.values(views)) view.identityChanged?.();
  }).catch(() => {});
  select('dice');
}

export default { panels: { arcade: { mount } } };

function tabletopSaveBrowser(ctx, actions) {
  const node = el('section', 'qmg-campaign-saves');
  node.hidden = true;
  const current = el('p', 'qmg-campaign-status');
  const header = el('div', 'qmg-campaign-heading');
  const list = el('div', 'qmg-save-list');
  const form = el('form', 'qmg-campaign-form');
  form.hidden = true;
  const model = el('input');
  const act = el('input');
  for (const input of [model, act]) { input.type = 'text'; input.required = true; input.maxLength = 60; }
  function field(label, input) {
    const wrap = el('label', 'qmg-campaign-field');
    wrap.append(el('span', null, label), input);
    return wrap;
  }
  const create = el('button', 'qmg-tabletop-button', '保存新幕');
  create.type = 'submit';
  const add = button(ctx, 'qmg-tabletop-button', '新建幕存档', () => {
    form.hidden = !form.hidden;
    if (!form.hidden) { model.value = selected?.module === '原有存档' ? '' : selected?.module ?? ''; act.focus(); }
  });
  const file = el('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  const upload = button(ctx, 'qmg-tabletop-button', '导入模组存档', () => file.click());
  const starter = button(ctx, 'qmg-tabletop-button', '打开《莫尔的账》入门模组', () => actions.change({ type: 'openStarter' }));
  header.append(el('h3', null, '模组存档'), current, starter, add, upload);
  form.append(field('模组名称', model), field('幕名称', act), create);
  node.append(header, list, form, file);

  let state, selected;
  let signature = '';
  let busy = false;
  const expanded = new Set();

  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !model.value.trim() || !act.value.trim()) return;
    const module = model.value.trim();
    expanded.add(module);
    if (await actions.change({ type: 'createSave', module, name: act.value.trim() })) {
      form.hidden = true;
      act.value = '';
    }
  };
  file.onchange = async () => {
    const source = file.files[0];
    file.value = '';
    if (!source || !state || busy) return;
    const revision = state.revision;
    try {
      if (source.size > 12 * 1024 * 1024) throw new Error('模组存档 JSON 最大 12 MB。');
      const { module, acts, actors } = JSON.parse((await source.text()).replace(/^\uFEFF/u, ''));
      if (typeof module === 'string') expanded.add(module.trim());
      if (!ctx.signal.aborted) await actions.change({ type: 'importModuleSave', module, acts, actors }, revision);
    } catch (error) { if (!ctx.signal.aborted) actions.report(error.message || '模组存档导入失败。'); }
  };

  function render(next) {
    state = next;
    selected = next.saves?.find(save => save.id === next.saveId);
    const editable = next.campaign.phase === 'sandbox' || next.campaign.role === 'gm';
    node.hidden = !selected;
    add.hidden = upload.hidden = !editable;
    starter.hidden = !editable || next.campaign.phase === 'active';
    if (!editable) form.hidden = true;
    current.textContent = selected ? `${selected.module} · ${selected.name}` : '';
    const value = JSON.stringify([next.saveId, next.saves, editable, next.campaign.phase]);
    if (signature === value) return;
    signature = value;
    const groups = new Map();
    for (const save of next.saves ?? []) {
      if (!groups.has(save.module)) groups.set(save.module, []);
      groups.get(save.module).push(save);
    }
    list.replaceChildren(...Array.from(groups, ([module, acts]) => {
      const group = el('details', 'qmg-save-module');
      group.open = module === selected?.module || expanded.has(module);
      group.ontoggle = () => { if (group.isConnected) group.open ? expanded.add(module) : expanded.delete(module); };
      const children = el('div', 'qmg-campaign-form');
      for (const entry of acts) {
        const control = el('button', 'qmg-tabletop-button', entry.name);
        control.type = 'button';
        control.onclick = () => void actions.change({ type: 'openSave', id: entry.id });
        if (entry.id === next.saveId) control.setAttribute('aria-current', 'true');
        const locked = !editable || entry.id === next.saveId || (next.campaign.phase === 'active' && module !== selected?.module);
        if (locked) control.dataset.saveLocked = 'true';
        control.disabled = busy || locked;
        children.append(control);
      }
      group.append(el('summary', null, module), children);
      return group;
    }));
  }

  return { node, render, setBusy(value) {
    busy = value;
    for (const control of node.querySelectorAll('input,button')) control.disabled = value || control.dataset.saveLocked === 'true';
  } };
}

function tabletopStarterGuide(ctx) {
  const guide = el('details', 'qmg-starter-guide');
  const body = el('div');
  guide.append(el('summary', null, '《莫尔的账》开场与第四版速查'), body);
  let loading = false;
  let loaded = false;
  guide.ontoggle = async () => {
    if (!guide.open || loaded || loading || ctx.signal.aborted) return;
    loading = true;
    body.textContent = '正在读取速查…';
    try {
      const content = await ctx.invoke('tabletopStarterGuide', []);
      if (ctx.signal.aborted) return;
      const paragraphs = content.trim().split(/\n\s*\n/u);
      body.replaceChildren(...paragraphs.map(block => {
        if (block.startsWith('# ')) return el('h3', null, block.slice(2));
        if (block.startsWith('## ')) return el('h4', null, block.slice(3));
        return el('p', null, block);
      }));
      loaded = true;
    } catch {
      if (!ctx.signal.aborted) body.textContent = '未能读取速查。重新展开可重试。';
    } finally {
      loading = false;
    }
  };
  return guide;
}

const tabletopTerrains = {
  plain: '空地', grass: '草地', forest: '森林', water: '水域', rock: '岩石',
  sand: '沙地', road: '道路', wall: '墙体', swamp: '沼泽', snow: '雪地',
};
const tabletopRoles = { player: '玩家', npc: 'NPC', monster: '怪物' };
const tabletopImageTypes = 'image/png,image/jpeg,image/webp,image/gif';
const tabletopMeters = { hp: '生命', mp: '法力' };
const tabletopBrowserKeyName = 'cortico.qiqi-mini-games.tabletop.member.v1';

function tabletopBrowserKey() {
  try {
    const stored = window.localStorage.getItem(tabletopBrowserKeyName);
    if (/^[0-9a-f]{64}$/.test(stored ?? '')) return stored;
    const key = Array.from(window.crypto.getRandomValues(new Uint8Array(32)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(tabletopBrowserKeyName, key);
    return window.localStorage.getItem(tabletopBrowserKeyName) === key ? key : null;
  } catch { return null; }
}

async function tabletopTokenData(file) {
  if (!tabletopImageTypes.split(',').includes(file.type)) throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
  if (file.size > 20 * 1024 * 1024) throw new Error('请选择小于 20 MB 的原图。');
  if (file.size <= 512 * 1024) return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('读不到这张图片。'));
    reader.readAsDataURL(file);
  });
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 384 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', .85);
  } finally {
    bitmap.close();
  }
}

function tabletopGame(ctx) {
  const pane = el('section', 'qmg-game qmg-tabletop');
  const columns = el('div', 'qmg-tabletop-layout');
  const main = el('section', 'qmg-tabletop-main');
  const rail = el('aside', 'qmg-tabletop-rail');
  const heading = el('h2', 'qmg-title', '跑团棋盘');
  const notice = el('p', 'qmg-tabletop-notice');
  notice.setAttribute('aria-live', 'polite');
  const campaign = campaignControls(ctx, { change, refresh, report });
  const gmScreen = tabletopGmScreen(ctx, { change, refresh, report });
  const saves = tabletopSaveBrowser(ctx, { change, report });
  columns.hidden = true;
  const dimensions = el('form', 'qmg-tabletop-controls');
  const width = numberField(1, 80, 16);
  const height = numberField(1, 80, 12);
  const resize = el('button', 'qmg-tabletop-button', '调整棋盘');
  resize.type = 'submit';
  dimensions.append(labeled('列', width), labeled('行', height), resize);
  const toolbox = el('div', 'qmg-tabletop-controls');
  const moveMode = button(ctx, 'qmg-tabletop-button', '放置棋子', () => setMode('move'));
  const terrainMode = button(ctx, 'qmg-tabletop-button', '绘制地形', () => setMode('paint'));
  const hint = el('p', 'qmg-tabletop-hint');
  const palette = el('div', 'qmg-tabletop-palette');
  const brushes = Object.entries(tabletopTerrains).map(([key, title]) => {
    const brush = button(ctx, 'qmg-tabletop-brush', title, () => {
      terrain = key;
      setMode('paint');
    });
    brush.dataset.terrain = key;
    palette.append(brush);
    return brush;
  });
  const scroll = el('div', 'qmg-tabletop-scroll');
  const grid = el('div', 'qmg-tabletop-grid');
  grid.setAttribute('aria-label', '跑团棋盘');
  scroll.append(grid);
  toolbox.append(moveMode, terrainMode);
  main.append(dimensions, toolbox, palette, hint, scroll);

  const random = el('section', 'qmg-tabletop-panel');
  const diceForm = el('form', 'qmg-tabletop-controls');
  const sides = el('select');
  for (const value of [4, 6, 8, 10, 12, 20, 100, 'custom']) sides.append(option(value, value === 'custom' ? '自定义' : `D${value}`));
  sides.value = '20';
  const custom = numberField(2, 1000, 30);
  const customLabel = labeled('面数', custom);
  customLabel.hidden = true;
  const count = numberField(1, 50, 1);
  const modifier = numberField(-10000, 10000, 0);
  const roll = el('button', 'qmg-tabletop-button', '掷骰');
  roll.type = 'submit';
  diceForm.append(labeled('骰子', sides), customLabel, labeled('颗数', count), labeled('修正', modifier), roll);
  sides.onchange = () => { customLabel.hidden = sides.value !== 'custom'; };
  diceForm.onsubmit = event => {
    event.preventDefault();
    void change({ type: 'random', kind: 'dice', sides: sides.value === 'custom' ? custom.valueAsNumber : Number(sides.value), count: count.valueAsNumber, modifier: modifier.valueAsNumber });
  };
  const quick = el('div', 'qmg-tabletop-controls');
  quick.append(button(ctx, 'qmg-tabletop-button', '抛硬币', () => void change({ type: 'random', kind: 'coin' })));
  const rps = el('select');
  for (const hand of Object.keys(hands)) rps.append(option(hand, hand));
  quick.append(labeled('猜拳', rps), button(ctx, 'qmg-tabletop-button', '出拳', () => void change({ type: 'random', kind: 'rps', move: rps.value })));
  const results = el('ol', 'qmg-tabletop-results');
  results.setAttribute('aria-live', 'polite');
  random.append(el('h3', null, '掷骰与判定'), diceForm, quick, results);

  const roster = el('section', 'qmg-tabletop-panel');
  const rosterActions = el('div', 'qmg-tabletop-controls');
  for (const [role, title] of Object.entries(tabletopRoles)) rosterActions.append(button(ctx, 'qmg-tabletop-button', `添加${title}`, () => openActor(null, role)));
  const actorImport = el('input');
  actorImport.type = 'file';
  actorImport.accept = '.json,application/json';
  actorImport.hidden = true;
  const importHelp = el('details');
  importHelp.append(el('summary', null, '导入格式'), el('code', null, '[{"role":"npc","name":"旅店老板","attributes":{"生命":12,"立场":"友善"}}]'),
    el('p', 'qmg-tabletop-hint', 'role 可填 player、npc 或 monster。导入会追加角色。'));
  rosterActions.append(button(ctx, 'qmg-tabletop-button', '导入 JSON', () => actorImport.click()), actorImport);
  actorImport.onchange = async () => {
    const file = actorImport.files[0];
    actorImport.value = '';
    if (!file) return;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('JSON 文件最大 3 MB。');
      const input = JSON.parse(await file.text());
      await change({ type: 'importActors', actors: Array.isArray(input) ? input : input.actors ?? [input] });
    } catch (error) { report(error.message || '导入失败。'); }
  };
  const editor = el('section', 'qmg-tabletop-editor');
  editor.hidden = true;
  const sheets = el('div', 'qmg-tabletop-sheets');
  roster.append(el('h3', null, '角色属性表'), rosterActions, importHelp, editor, sheets);
  rail.append(gmScreen.node, random, roster);
  columns.append(main, rail);
  pane.append(heading, tabletopStarterGuide(ctx), saves.node, campaign.node, notice, columns);

  let state;
  let key;
  let busy = false;
  let syncing = false;
  let visible = false;
  let polling;
  let mode = 'move';
  let terrain = 'grass';
  let selected = null;
  let gridSize = '';
  let stroke = null;
  const images = new Map();
  const expanded = new Set();
  ctx.own({ dispose() { for (const { url } of images.values()) if (url) URL.revokeObjectURL(url); } });

  function option(value, label) {
    const entry = el('option', null, label);
    entry.value = value;
    return entry;
  }

  function labeled(label, input) {
    const field = el('label', 'qmg-tabletop-field');
    field.append(el('span', null, label), input);
    return field;
  }

  function numberField(min, max, value) {
    const input = el('input');
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.value = value;
    input.required = true;
    return input;
  }

  function report(message = '') { notice.textContent = message; }

  function manageBoard() {
    return state?.campaign?.phase === 'sandbox' || state?.campaign?.role === 'gm';
  }

  function activePlayer() {
    return state?.campaign?.phase === 'active' && state.campaign.role === 'player';
  }

  function canControl(actor) {
    return !!actor && (manageBoard() || (activePlayer() && actor.role === 'player' && actor.ownerId === state.campaign.memberId));
  }

  function setBusy(value) {
    busy = value;
    campaign.setBusy(value);
    saves.setBusy(value);
    gmScreen.setBusy(value);
  }

  function setMode(next) {
    mode = next === 'paint' && manageBoard() ? 'paint' : 'move';
    moveMode.setAttribute('aria-pressed', String(mode === 'move'));
    terrainMode.setAttribute('aria-pressed', String(mode === 'paint'));
    for (const brush of brushes) brush.setAttribute('aria-pressed', String(mode === 'paint' && brush.dataset.terrain === terrain));
    const actor = state?.actors.find(actor => actor.id === selected);
    hint.textContent = mode === 'paint' ? `画笔：${tabletopTerrains[terrain]}。点击或拖动上色。`
      : actor ? `正在放置 ${actor.name}。点击棋盘格放置或移动。`
      : activePlayer() ? '选中分配给你的角色，再点击棋盘格移动。' : '选中右侧的角色，再点击棋盘格放置。';
  }

  function renderBoard() {
    const size = `${state.width}×${state.height}`;
    if (size !== gridSize) {
      gridSize = size;
      grid.style.setProperty('--tabletop-columns', state.width);
      const tiles = document.createDocumentFragment();
      for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
          const tile = el('button', 'qmg-tabletop-cell');
          tile.type = 'button';
          tile.tabIndex = x === 0 && y === 0 ? 0 : -1;
          tile.dataset.cell = `${x},${y}`;
          tiles.append(tile);
        }
      }
      grid.replaceChildren(tiles);
    }
    const positions = new Map();
    for (const actor of state.actors) {
      if (!actor.position) continue;
      const key = `${actor.position.x},${actor.position.y}`;
      if (!positions.has(key)) positions.set(key, []);
      positions.get(key).push(actor);
    }
    for (const tile of grid.children) {
      const key = tile.dataset.cell;
      const ground = state.terrain[key] ?? 'plain';
      const actors = positions.get(key) ?? [];
      const [x, y] = key.split(',').map(Number);
      const title = `${x + 1} 列 ${y + 1} 行 · ${tabletopTerrains[ground]}${actors.length ? ` · ${actors.map(actor => actor.name).join('、')}` : ''}`;
      if (tile.title !== title) {
        tile.title = title;
        tile.setAttribute('aria-label', title);
      }
      tile.dataset.terrain = ground;
      const signature = JSON.stringify(actors.map(actor => [actor.id, actor.name, actor.role, actor.id === selected, images.get(actor.imageId)?.url]));
      if (tile.dataset.tokens !== signature) {
        tile.dataset.tokens = signature;
        tile.replaceChildren(...actors.slice(0, 3).map(actor => token(actor, true)));
        if (actors.length > 3) tile.append(el('span', 'qmg-tabletop-overflow', `+${actors.length - 3}`));
      }
    }
  }

  function token(actor, onBoard = false) {
    const icon = el('span', 'qmg-tabletop-token');
    icon.dataset.role = actor.role;
    if (onBoard && actor.id === selected) icon.classList.add('qmg-tabletop-token-selected');
    const image = images.get(actor.imageId)?.url;
    if (image) {
      const img = el('img');
      img.alt = '';
      img.src = image;
      icon.append(img);
    } else icon.textContent = Array.from(actor.name)[0];
    return icon;
  }

  function loadImages() {
    const needed = new Set(state.actors.map(actor => actor.imageId).filter(Boolean));
    for (const [id, entry] of images) {
      if (needed.has(id)) continue;
      if (entry.url) URL.revokeObjectURL(entry.url);
      images.delete(id);
    }
    for (const id of needed) {
      if (images.has(id)) continue;
      const entry = { url: null };
      images.set(id, entry);
      void ctx.invokeBinary('tabletopImage', [id, key]).then(blob => {
        if (ctx.signal.aborted || images.get(id) !== entry) return;
        entry.url = URL.createObjectURL(blob);
        if (!stroke && !columns.hidden) { renderBoard(); renderSheets(); }
      }).catch(() => { if (images.get(id) === entry) images.delete(id); });
    }
  }

  function renderSheets() {
    const groups = Object.entries(tabletopRoles).map(([role, title]) => {
      const group = el('section', 'qmg-tabletop-sheet-group');
      group.append(el('h4', null, title));
      const actors = state.actors.filter(actor => actor.role === role);
      if (!actors.length) group.append(el('p', 'qmg-tabletop-hint', '还没有角色。'));
      for (const actor of actors) {
        const card = el('details', 'qmg-tabletop-sheet');
        card.open = expanded.has(actor.id) || selected === actor.id;
        card.ontoggle = () => {
          if (!card.isConnected) return;
          if (card.open) expanded.add(actor.id); else expanded.delete(actor.id);
        };
        const summary = el('summary');
        const position = actor.position ? `${actor.position.x + 1}, ${actor.position.y + 1}` : '未上场';
        summary.append(token(actor), el('strong', null, actor.name), el('span', 'qmg-tabletop-coords', position));
        const editable = canControl(actor);
        const meters = el('div', 'qmg-tabletop-meters');
        for (const [name, label] of Object.entries(tabletopMeters)) meters.append(renderMeter(actor, name, label, editable));
        const attrs = el('dl', 'qmg-tabletop-attrs');
        for (const { label, value, modifier = 0 } of actor.attributes) {
          const rowValue = el('dd', null, value);
          if (modifier) {
            const sign = modifier > 0 ? `+${modifier}` : String(modifier);
            const base = numberValue(value);
            const effective = base === null ? `临时 ${sign}` : `${sign} → ${Number((base + modifier).toFixed(8))}`;
            rowValue.append(el('span', 'qmg-tabletop-stat-modifier', effective));
          }
          attrs.append(el('dt', null, label), rowValue);
        }
        const actions = el('div', 'qmg-tabletop-controls');
        if (editable) {
          const choose = sheetButton(selected === actor.id ? '已选棋子' : '选择棋子', () => {
            selected = actor.id;
            setMode('move');
            renderBoard();
            renderSheets();
          });
          choose.setAttribute('aria-pressed', String(selected === actor.id));
          actions.append(choose, sheetButton('调整数值', () => openStats(actor)));
          if (actor.position) actions.append(sheetButton('撤下棋子', () => void change({ type: 'move', id: actor.id, position: null })));
        }
        if (manageBoard()) actions.append(sheetButton('编辑角色', () => openActor(actor)));
        card.append(summary, meters, attrs, actions);
        group.append(card);
      }
      return group;
    });
    sheets.replaceChildren(...groups);
  }

  function sheetButton(label, action) {
    const node = el('button', 'qmg-tabletop-button', label);
    node.type = 'button';
    node.onclick = action;
    return node;
  }

  function numberValue(value) {
    const valueText = String(value).trim();
    return valueText && Number.isFinite(Number(valueText)) ? Number(valueText) : null;
  }

  function renderMeter(actor, name, label, editable) {
    const row = el('div', 'qmg-tabletop-meter');
    row.dataset.meter = name;
    const meter = actor.meters?.[name];
    const caption = el('span', 'qmg-tabletop-meter-label', `${label} ${meter ? `${meter.current} / ${meter.max}` : '未设置'}`);
    row.append(caption);
    if (!meter) return row;
    const progress = el('progress');
    progress.max = meter.max || 1;
    progress.value = meter.current;
    progress.setAttribute('aria-label', label);
    row.append(progress);
    if (editable) {
      const controls = el('div', 'qmg-tabletop-meter-buttons');
      for (const [amount, sign] of [[-1, '−'], [1, '+']]) {
        const control = sheetButton(sign, () => void change({ type: 'updateActorStats', id: actor.id, meters: { [name]: { current: meter.current + amount } } }));
        control.setAttribute('aria-label', `${actor.name}的${label}${amount > 0 ? '+1' : '−1'}`);
        control.disabled = amount < 0 ? meter.current <= 0 : meter.current >= meter.max;
        controls.append(control);
      }
      row.append(controls);
    }
    return row;
  }

  function renderResults() {
    results.replaceChildren(...state.rolls.map(entry => {
      let summary;
      if (entry.kind === 'dice') {
        const sign = entry.modifier > 0 ? `+${entry.modifier}` : entry.modifier || '';
        summary = `${entry.count}D${entry.sides}${sign} = ${entry.total}（${entry.values.join('、')}）`;
      } else if (entry.kind === 'coin') summary = `硬币：${entry.face}`;
      else summary = `猜拳：你出${entry.player}，对方出${entry.opponent} · ${{ win: '胜', lose: '负', draw: '平' }[entry.outcome]}`;
      const row = el('li', null, summary);
      row.title = new Date(entry.at).toLocaleString();
      return row;
    }));
  }

  function present(next) {
    const resized = !state || state.mapId !== next.mapId || state.width !== next.width || state.height !== next.height;
    const identityChanged = !state || state.campaign?.role !== next.campaign?.role || state.campaign?.memberId !== next.campaign?.memberId;
    state = next;
    const manager = manageBoard();
    columns.hidden = !manager && state.campaign?.role !== 'player';
    dimensions.hidden = toolbox.hidden = palette.hidden = rosterActions.hidden = importHelp.hidden = !manager;
    random.hidden = !manager && !activePlayer();
    if (columns.hidden) editor.hidden = true;
    if (resized) { width.value = state.width; height.value = state.height; }
    if (!canControl(state.actors.find(actor => actor.id === selected))) selected = null;
    if (resized || identityChanged) scroll.scrollTop = scroll.scrollLeft = 0;
    campaign.render(state);
    saves.render(state);
    gmScreen.render(state);
    setMode(mode);
    renderBoard();
    renderSheets();
    renderResults();
    loadImages();
  }

  async function change(action, expectedRevision = state?.revision) {
    if (!state || busy || ctx.signal.aborted) return false;
    if ((action.type === 'createLobby' || action.type === 'joinLobby')
      && (!key || tabletopBrowserKey() !== key)) {
      report('当前浏览器无法持续保存跑团身份。请允许本地存储，并刷新棋盘后再入席。');
      return false;
    }
    setBusy(true);
    report();
    try {
      const reply = await ctx.invoke('tabletopChange', [expectedRevision, action, key]);
      if (ctx.signal.aborted) return false;
      present(reply.state);
      if (reply.conflict) { report('另一页面更新了棋盘。已载入最新状态，请重试刚才的操作。'); return false; }
      if (action.type === 'importMap') report('地图已导入。可在战役路线中打开。');
      if (action.type === 'saveGmScreen') report('城主帷幕已保存。');
      if (action.type === 'importModuleSave' || action.type === 'createSave') report('存档已添加。可在模组下打开对应幕。');
      if (action.type === 'openStarter') report('已载入《莫尔的账》。展开上方速查即可开始。');
      return true;
    } catch (error) {
      if (!ctx.signal.aborted) { report(error.message || '棋盘保存失败。'); renderBoard(); }
      return false;
    } finally { setBusy(false); }
  }

  function actorSnapshot(actor, includeStats = false) {
    if (!actor) return null;
    const attributes = actor.attributes.map(({ label, value, modifier = 0 }) => includeStats ? [label, value, modifier] : [label, value]);
    return JSON.stringify(includeStats ? [attributes, actor.meters] : [actor.name, actor.role, actor.imageId, attributes]);
  }

  function editorIsCurrent(actor, includeStats = false) {
    if (!actor) return true;
    const latest = state.actors.find(item => item.id === actor.id);
    if (actorSnapshot(actor, includeStats) === actorSnapshot(latest, includeStats)) return true;
    report('这个角色的数据已经更新。请重新打开编辑区，再核对和提交。');
    return false;
  }

  function closeEditor() {
    editor.hidden = true;
    editor.replaceChildren();
  }

  function openStats(actor) {
    if (!state || busy || !canControl(actor)) return;
    const form = el('form', 'qmg-tabletop-actor-form');
    form.append(el('h4', null, `调整 ${actor.name} 的数值`));
    const manager = manageBoard();
    const inputs = {};
    for (const [name, label] of Object.entries(tabletopMeters)) {
      const meter = actor.meters?.[name];
      if (!manager && !meter) continue;
      const row = el('div', 'qmg-tabletop-stat-fields');
      const current = numberField(0, 1000000, meter?.current ?? '');
      current.required = !manager;
      const max = numberField(0, 1000000, meter?.max ?? '');
      max.required = false;
      max.readOnly = !manager;
      inputs[name] = { current, max };
      row.append(labeled(`${label}当前`, current), labeled(`${label}上限`, max));
      form.append(row);
    }
    if (manager) form.append(el('p', 'qmg-tabletop-hint', '当前值和上限都留空，即停用该项数值。'));
    if (actor.attributes.length) form.append(el('h4', null, '属性临时修正'));
    const modifierInputs = actor.attributes.map(({ label, value, modifier = 0 }) => {
      const input = numberField(-1000000, 1000000, modifier);
      input.required = false;
      const row = el('div', 'qmg-tabletop-stat-fields');
      row.append(el('span', null, `${label} · ${value}`), labeled('临时加减', input));
      form.append(row);
      return input;
    });
    const controls = el('div', 'qmg-tabletop-controls');
    const save = el('button', 'qmg-tabletop-button', '保存数值');
    save.type = 'submit';
    controls.append(save, sheetButton('取消', closeEditor));
    form.append(controls);
    form.onsubmit = async event => {
      event.preventDefault();
      if (!editorIsCurrent(actor, true)) return;
      const meters = {};
      for (const [name, { current, max }] of Object.entries(inputs)) {
        if (manager && !current.value && !max.value) { meters[name] = null; continue; }
        if (!current.value || !max.value || current.valueAsNumber > max.valueAsNumber) {
          report(`${tabletopMeters[name]}需要填写当前值与上限，且当前值不能大于上限。`);
          return;
        }
        meters[name] = manager ? { current: current.valueAsNumber, max: max.valueAsNumber } : { current: current.valueAsNumber };
      }
      const modifiers = modifierInputs.map(input => input.value ? input.valueAsNumber : 0);
      save.disabled = true;
      try {
        if (await change({ type: 'updateActorStats', id: actor.id, meters, modifiers }) && form.isConnected) closeEditor();
      } finally { save.disabled = false; }
    };
    editor.hidden = false;
    editor.replaceChildren(form);
    form.querySelector('input')?.focus();
  }

  function openActor(actor, defaultRole = 'player') {
    if (!state || busy || !manageBoard()) return;
    const form = el('form', 'qmg-tabletop-actor-form');
    const name = el('input');
    name.required = true;
    name.maxLength = 60;
    name.value = actor?.name ?? '';
    const role = el('select');
    for (const [key, title] of Object.entries(tabletopRoles)) role.append(option(key, title));
    role.value = actor?.role ?? defaultRole;
    const image = el('input');
    image.type = 'file';
    image.accept = tabletopImageTypes;
    const removeImage = el('input');
    removeImage.type = 'checkbox';
    const attributes = el('div', 'qmg-tabletop-attr-edit');
    function addAttribute(labelValue = '', valueText = '') {
      if (attributes.children.length >= 40) return;
      const row = el('div', 'qmg-tabletop-attr-row');
      const label = el('input');
      label.maxLength = 60;
      label.placeholder = '属性名';
      label.setAttribute('aria-label', '属性名');
      label.value = labelValue;
      const value = el('input');
      value.maxLength = 500;
      value.placeholder = '属性值';
      value.setAttribute('aria-label', '属性值');
      value.value = valueText;
      const del = el('button', 'qmg-tabletop-button', '移除');
      del.type = 'button';
      del.onclick = () => row.remove();
      row.append(label, value, del);
      attributes.append(row);
    }
    for (const row of actor?.attributes ?? []) addAttribute(row.label, row.value);
    if (!actor) addAttribute();
    const controls = el('div', 'qmg-tabletop-controls');
    const save = el('button', 'qmg-tabletop-button', '保存角色');
    save.type = 'submit';
    controls.append(save, sheetButton('取消', closeEditor));
    if (actor) controls.append(button(ctx, 'qmg-tabletop-button', '删除角色', async () => {
      if (!manageBoard() || !editorIsCurrent(actor)) return;
      const revision = state.revision;
      if (await ctx.ui.confirm({ title: `删除「${actor.name}」？`, body: '属性和棋子也会删除。', danger: true })) {
        if (await change({ type: 'deleteActor', id: actor.id }, revision) && form.isConnected) closeEditor();
      }
    }));
    form.append(labeled('名称', name), labeled('类型', role), labeled('棋子图片', image));
    if (actor?.imageId) form.append(labeled('移除当前图片', removeImage));
    form.append(attributes, sheetButton('添加属性', () => addAttribute()), controls);
    form.onsubmit = async event => {
      event.preventDefault();
      if (!editorIsCurrent(actor)) return;
      save.disabled = true;
      try {
        const rows = Array.from(attributes.children, row => ({ label: row.children[0].value, value: row.children[1].value }))
          .filter(({ label, value }) => label.trim() || value.trim());
        const imageData = image.files[0] ? await tabletopTokenData(image.files[0]) : removeImage.checked ? null : undefined;
        if (!form.isConnected || !editorIsCurrent(actor)) return;
        if (await change({ type: 'saveActor', id: actor?.id, actor: { name: name.value, role: role.value, attributes: rows }, image: imageData }) && form.isConnected) closeEditor();
      } catch (error) { report(error.message || '无法读取棋子图片。'); }
      finally { save.disabled = false; }
    };
    editor.hidden = false;
    editor.replaceChildren(form);
    name.focus();
  }

  function cellOf(event) { return event.target.closest('.qmg-tabletop-cell'); }
  function point(key) { const [x, y] = key.split(',').map(Number); return { x, y }; }
  function focusCell(tile) {
    const previous = grid.querySelector('[tabindex="0"]');
    if (previous) previous.tabIndex = -1;
    tile.tabIndex = 0;
    tile.focus();
  }

  function paintCell(tile) {
    stroke.cells.add(tile.dataset.cell);
    tile.dataset.terrain = stroke.terrain;
  }
  grid.onpointerdown = event => {
    const tile = cellOf(event);
    if (!tile || busy || !manageBoard() || mode !== 'paint' || event.button !== 0) return;
    stroke = { terrain, cells: new Set() };
    paintCell(tile);
  };
  grid.onpointerover = event => { const tile = cellOf(event); if (stroke && tile) paintCell(tile); };
  window.addEventListener('pointerup', () => {
    if (!stroke) return;
    const action = { type: 'paint', terrain: stroke.terrain, cells: Array.from(stroke.cells, point) };
    stroke = null;
    void change(action).then(saved => { if (!saved && state && !ctx.signal.aborted) renderBoard(); });
  }, { signal: ctx.signal });
  window.addEventListener('pointercancel', () => { if (stroke) { stroke = null; renderBoard(); } }, { signal: ctx.signal });
  grid.onclick = event => {
    const tile = cellOf(event);
    if (!tile || busy) return;
    focusCell(tile);
    const position = point(tile.dataset.cell);
    if (mode === 'paint' && manageBoard()) {
      if (event.detail === 0) void change({ type: 'paint', terrain, cells: [position] });
    } else if (selected && canControl(state.actors.find(actor => actor.id === selected))) void change({ type: 'move', id: selected, position });
  };
  grid.onkeydown = event => {
    const tile = cellOf(event);
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!tile || !direction) return;
    event.preventDefault();
    const { x, y } = point(tile.dataset.cell);
    const nextX = x + direction[0];
    const nextY = y + direction[1];
    if (nextX >= 0 && nextX < state.width && nextY >= 0 && nextY < state.height) focusCell(grid.children[nextY * state.width + nextX]);
  };
  dimensions.onsubmit = async event => {
    event.preventDefault();
    if (!state || busy || !manageBoard()) return;
    const w = width.valueAsNumber;
    const h = height.valueAsNumber;
    const revision = state.revision;
    if ((w < state.width || h < state.height) && !await ctx.ui.confirm({
      title: '缩小棋盘？', body: '超出范围的地形会移除，棋子会撤下，角色属性仍保留。', danger: true,
    })) return;
    await change({ type: 'resize', width: w, height: h }, revision);
  };

  async function refresh(background = false) {
    if (busy || syncing || stroke || ctx.signal.aborted) return false;
    syncing = true;
    try {
      key ??= tabletopBrowserKey();
      const next = await ctx.invoke('tabletopState', [key]);
      if (ctx.signal.aborted || busy || stroke || (state && next.revision < state.revision)) return false;
      if (!background) report();
      if (!background || !state || next.revision !== state.revision) present(next);
      return true;
    } catch (error) {
      if ((!background || !state) && !ctx.signal.aborted) report(error.message || '读不到跑团棋盘。');
      return false;
    } finally { syncing = false; }
  }

  function queueRefresh() {
    polling?.dispose?.();
    polling = undefined;
    if (!visible || ctx.signal.aborted) return;
    const inSession = state?.campaign?.phase === 'lobby' || state?.campaign?.phase === 'active';
    polling = ctx.timeout(() => { void refresh(true).finally(queueRefresh); }, inSession ? 1800 : 6000);
  }

  setMode(mode);
  return {
    node: pane,
    enter() { visible = true; void refresh().finally(queueRefresh); },
    leave() { visible = false; polling?.dispose?.(); polling = undefined; },
  };
}
/* Agent handoff */
function handoffGame(ctx) {
  const categories = [
    ['rules', '规则', '规则书、速查表或已采用的房规'],
    ['module', '模组', '冒险正文、地图或续团记录'],
    ['characters', '角色卡', '这次布团使用的人物卡'],
  ];
  const mib = 1024 * 1024;
  const maxFileBytes = 96 * mib;
  const maxPackageBytes = 512 * mib;
  const chunkSize = 6 * mib;
  const maxFiles = 80;
  const ownerKeyName = 'cortico.qiqi-mini-games.handoff.ownerKey.v1';
  const pane = el('section', 'qmg-game qmg-handoff');
  const layout = el('div', 'qmg-handoff-layout');
  const form = el('form', 'qmg-handoff-form');
  const titleInput = el('input', 'qmg-handoff-input');
  titleInput.type = 'text';
  titleInput.maxLength = 100;
  titleInput.placeholder = '例如 莫尔的账 第三幕';
  titleInput.required = true;
  const heading = el('h2', 'qmg-title', 'Agent 交接包');
  const intro = el('p', 'qmg-handoff-note', '把规则、模组和角色卡打成一份包。领取清单会引导 Agent 先读内置布团技能。');
  const title = el('label', 'qmg-handoff-title');
  title.append(el('span', null, '交接包名称'), titleInput);
  const pickers = new Map();
  const picked = new Map(categories.map(([category]) => [category, []]));
  const formatBytes = (bytes) => bytes < 1024 ? `${bytes} B`
    : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

  for (const [category, label, detail] of categories) {
    const group = el('fieldset', 'qmg-handoff-picker');
    const choose = el('label', 'qmg-handoff-picker-label');
    const input = el('input', 'qmg-handoff-file');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('aria-label', `选择${label}文件`);
    input.addEventListener('change', () => {
      for (const file of input.files ?? []) {
        if (!picked.get(category).some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) {
          picked.get(category).push(file);
        }
      }
      input.value = '';
      renderPicked();
    }, { signal: ctx.signal });
    choose.append(el('span', 'qmg-handoff-note', detail), input);
    const files = el('ul', 'qmg-handoff-files');
    group.append(el('legend', null, label), choose, files);
    form.append(group);
    pickers.set(category, { input, files });
  }

  const capacity = el('p', 'qmg-handoff-note');
  const sharing = el('p', 'qmg-handoff-note', '持有链接的人可读取包内文件。含主持人资料的包只交给负责布团的 Agent。');
  const publish = el('button', 'qmg-action qmg-handoff-publish', '打包并发布');
  publish.type = 'submit';
  const status = el('p', 'qmg-handoff-status');
  status.setAttribute('role', 'status');
  form.prepend(title);
  form.append(capacity, sharing, publish, status);

  const shelf = el('section', 'qmg-handoff-shelf');
  const shelfHeader = el('div', 'qmg-handoff-shelf-header');
  const refresh = button(ctx, 'qmg-more', '刷新', () => void loadPackages());
  shelfHeader.append(el('h3', null, '交接包'), refresh);
  const shelfStatus = el('p', 'qmg-handoff-note');
  shelfStatus.setAttribute('role', 'status');
  const cards = el('div', 'qmg-handoff-packages');
  shelf.append(shelfHeader, shelfStatus, cards);
  layout.append(form, shelf);
  pane.append(heading, intro, layout);

  let busy = false;
  let loading = false;
  let refreshGeneration = 0;
  let currentDraft;

  function ownerKey() {
    const stored = window.localStorage.getItem(ownerKeyName);
    if (/^[a-f0-9]{64}$/.test(stored ?? '')) return stored;
    const bytes = window.crypto.getRandomValues(new Uint8Array(32));
    const key = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(ownerKeyName, key);
    return key;
  }

  function report(value, error = false) {
    status.textContent = value;
    status.classList.toggle('qmg-handoff-error', error);
  }

  function renderPicked() {
    for (const [category, { input, files }] of pickers) {
      input.disabled = busy;
      files.replaceChildren();
      for (const file of picked.get(category)) {
        const item = el('li', 'qmg-handoff-file-row');
        const caption = el('span', null, `${file.name} · ${formatBytes(file.size)}`);
        const remove = el('button', 'qmg-more', '移除');
        remove.type = 'button';
        remove.disabled = busy;
        remove.setAttribute('aria-label', `移除 ${file.name}`);
        remove.addEventListener('click', () => {
          picked.set(category, picked.get(category).filter(selected => selected !== file));
          renderPicked();
        });
        item.append(caption, remove);
        files.append(item);
      }
    }
    titleInput.disabled = busy;
    publish.disabled = busy;
    const files = Array.from(picked.values()).flat();
    const bytes = files.reduce((sum, file) => sum + file.size, 0);
    capacity.textContent = `已选 ${files.length}/${maxFiles} 个文件 · ${formatBytes(bytes)} / 512 MB，单个文件最多 96 MB。`;
  }

  function asBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        if (typeof reader.result !== 'string' || !reader.result.includes(',')) return reject(new Error(`无法读取 ${file.name}。`));
        resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      }, { once: true });
      reader.addEventListener('error', () => reject(new Error(`无法读取 ${file.name}。`)), { once: true });
      reader.readAsDataURL(file);
    });
  }

  function handoffUrl(path) {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
    const url = new URL(path, window.location.origin);
    return url.origin === window.location.origin ? url.href : null;
  }

  async function copyLink(input, feedback) {
    try {
      await navigator.clipboard.writeText(input.value);
      feedback.textContent = '已复制领取链接。';
    } catch {
      input.focus();
      input.select();
      feedback.textContent = '链接已选中，可以手动复制。';
    }
  }

  function renderPackages(packages) {
    cards.replaceChildren();
    shelfStatus.textContent = packages.length ? '' : '暂未创建交接包。';
    for (const pack of packages) {
      const card = el('article', 'qmg-handoff-card');
      card.append(el('h4', null, pack.title));
      const packStatus = pack.status === 'published' ? '可领取' : pack.status === 'publishing' ? '打包中' : '未发布';
      card.append(el('p', 'qmg-handoff-note', `${packStatus} · ${pack.files.length} 个文件 · ${formatBytes(pack.bytes)}`));
      if (pack.files.length) {
        const details = el('details', 'qmg-handoff-detail');
        const files = el('ul', 'qmg-handoff-files');
        for (const file of pack.files) {
          const group = categories.find(([key]) => key === file.category)?.[1] ?? file.category;
          files.append(el('li', null, `${group} · ${file.name}`));
        }
        details.append(el('summary', null, '查看包内资料'), files);
        card.append(details);
      }
      const discovery = handoffUrl(pack.claimUrl);
      const archive = handoffUrl(pack.downloadUrl);
      const tools = el('div', 'qmg-handoff-actions');
      const feedback = el('p', 'qmg-handoff-note');
      feedback.setAttribute('role', 'status');
      if (discovery) {
        const label = el('label', 'qmg-handoff-title');
        const input = el('input', 'qmg-handoff-input');
        input.type = 'url';
        input.readOnly = true;
        input.value = discovery;
        label.append(el('span', null, 'Agent 领取链接'), input);
        const open = el('a', 'qmg-handoff-button', '打开领取清单');
        open.href = discovery;
        open.target = '_blank';
        open.rel = 'noopener noreferrer';
        tools.append(open);
        tools.append(button(ctx, 'qmg-handoff-button', '复制链接', () => void copyLink(input, feedback)));
        if (archive) {
          const download = el('a', 'qmg-handoff-button', '下载 ZIP');
          download.href = archive;
          download.setAttribute('download', '');
          tools.append(download);
        }
        card.append(label);
      }
      if (pack.status === 'published' || pack.status === 'draft') {
        const action = pack.status === 'published' ? '撤回链接' : '丢弃草稿';
        tools.append(button(ctx, 'qmg-more qmg-handoff-revoke', action, () => void revoke(pack, feedback)));
      }
      card.append(tools, feedback);
      cards.append(card);
    }
  }

  async function loadPackages() {
    if (ctx.signal.aborted) return;
    const generation = ++refreshGeneration;
    loading = true;
    refresh.disabled = true;
    shelfStatus.textContent = '正在读取交接包…';
    try {
      const result = await ctx.invoke('handoffList', [ownerKey()]);
      if (!ctx.signal.aborted && generation === refreshGeneration) renderPackages(result);
    } catch (error) {
      if (!ctx.signal.aborted && generation === refreshGeneration) shelfStatus.textContent = error?.message || '读取失败，请刷新重试。';
    } finally {
      if (generation === refreshGeneration) {
        loading = false;
        refresh.disabled = false;
      }
    }
  }

  async function revoke(pack, feedback) {
    if (busy || loading) return;
    try {
      const published = pack.status === 'published';
      const confirmed = await ctx.ui.confirm({
        title: published ? '撤回领取链接？' : '丢弃草稿？',
        body: published ? '旧链接将无法领取。此前下载的副本仍由领用者保管。' : '已上传到草稿中的文件将移除。',
        danger: true,
      });
      if (!confirmed || ctx.signal.aborted) return;
      await ctx.invoke('handoffRevoke', [ownerKey(), pack.id]);
      if (currentDraft?.id === pack.id) currentDraft = undefined;
      await loadPackages();
    } catch (error) {
      if (!ctx.signal.aborted) feedback.textContent = error?.message || '撤回失败，请重试。';
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || ctx.signal.aborted) return;
    const title = titleInput.value.trim();
    if (!title) { report('请填写交接包名称。', true); titleInput.focus(); return; }
    const missing = categories.find(([category]) => !picked.get(category).length);
    if (missing) { report(`请添加${missing[1]}文件。`, true); pickers.get(missing[0]).input.focus(); return; }
    const selection = Array.from(picked.entries(), ([category, files]) => files.map(file => ({ category, file }))).flat();
    if (selection.length > maxFiles) { report(`最多可加入 ${maxFiles} 个文件。`, true); return; }
    if (selection.some(({ file }) => file.size > maxFileBytes || file.size === 0)) {
      report('文件不能为空，单个文件最多 96 MB。', true);
      return;
    }
    if (selection.reduce((sum, { file }) => sum + file.size, 0) > maxPackageBytes) { report('文件总大小最多 512 MB。', true); return; }
    for (const files of picked.values()) {
      if (new Set(files.map(file => file.name.toLowerCase())).size < files.length) {
        report('同一栏中有重名文件，请先移除其中一个。', true);
        return;
      }
    }
    busy = true;
    renderPicked();
    report('正在准备交接包…');
    try {
      const key = ownerKey();
      const resumes = currentDraft?.title === title && currentDraft.selection.length === selection.length
        && selection.every(({ file, category }, index) => currentDraft.selection[index].file === file && currentDraft.selection[index].category === category);
      if (!resumes) {
        const draft = await ctx.invoke('handoffBegin', [key, title]);
        currentDraft = { id: draft.id, title, selection, uploaded: false };
      }
      if (!currentDraft.uploaded) {
        for (const [index, { category, file }] of selection.entries()) {
          let offset = 0;
          while (offset < file.size) {
            const progress = Math.floor(100 * offset / file.size);
            report(`正在上传 ${index + 1}/${selection.length} · ${file.name} · ${progress}%`);
            const data = await asBase64(file.slice(offset, offset + chunkSize));
            if (ctx.signal.aborted) return;
            const result = await ctx.invoke('handoffAdd', [key, currentDraft.id, category, file.name, data, offset, file.size]);
            if (!Number.isSafeInteger(result?.received) || result.received <= offset || result.received > file.size) {
              throw new Error(`上传进度无效：${file.name}。`);
            }
            offset = result.received;
          }
        }
        currentDraft.uploaded = true;
      }
      report('正在生成领取清单和 ZIP…');
      await ctx.invoke('handoffPublish', [key, currentDraft.id]);
      if (ctx.signal.aborted) return;
      currentDraft = undefined;
      titleInput.value = '';
      for (const files of picked.values()) files.length = 0;
      report('已发布。可复制领取链接或下载 ZIP。');
      await loadPackages();
    } catch (error) {
      if (!ctx.signal.aborted) {
        report(error?.message || '打包失败，请重试。', true);
        await loadPackages();
      }
    } finally {
      busy = false;
      if (!ctx.signal.aborted) renderPicked();
    }
  }, { signal: ctx.signal });

  if (['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
    shelf.append(el('p', 'qmg-handoff-note', '当前链接只能在这台电脑使用。其他设备上的 Agent 可接收下载的 ZIP。'));
  }
  renderPicked();
  return { node: pane, enter() { void loadPackages(); } };
}
/* Tabletop campaign */
function campaignControls(ctx, actions) {
  const node = el('section', 'qmg-campaign');
  node.setAttribute('aria-label', '跑团会话和地图');
  const session = el('section', 'qmg-campaign-session');
  const sessionHeader = el('div', 'qmg-campaign-heading');
  const sessionState = el('p', 'qmg-campaign-status', '正在读取会话…');
  sessionState.setAttribute('role', 'status');
  const refresh = button(ctx, 'qmg-tabletop-button', '刷新会话', () => void actions.refresh());
  const sessionBody = el('div', 'qmg-campaign-session-body');
  sessionHeader.append(el('h3', null, '跑团会话'), sessionState, refresh);
  session.append(sessionHeader, sessionBody);

  const maps = el('section', 'qmg-campaign-maps');
  maps.hidden = true;
  const mapsHeading = el('div', 'qmg-campaign-heading');
  const currentMap = el('p', 'qmg-campaign-status');
  mapsHeading.append(el('h3', null, '战役路线'), currentMap);
  const route = el('ol', 'qmg-campaign-route');
  route.setAttribute('aria-label', '主线路线');
  const otherMaps = el('div', 'qmg-campaign-side-maps');
  const mapTools = el('div', 'qmg-campaign-tools');
  const mapFile = el('input');
  mapFile.type = 'file';
  mapFile.accept = '.json,application/json';
  mapFile.hidden = true;
  mapFile.onchange = async () => {
    const file = mapFile.files[0];
    mapFile.value = '';
    if (!file || !state || busy) return;
    const revision = state.revision;
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('地图 JSON 文件最大 3 MB。');
      const map = JSON.parse((await file.text()).replace(/^\uFEFF/u, ''));
      if (!ctx.signal.aborted) await actions.change({ type: 'importMap', map }, revision);
    } catch (error) { if (!ctx.signal.aborted) actions.report(error.message || '地图导入失败。'); }
  };
  const mapEditor = el('form', 'qmg-campaign-map-editor');
  const mapEditorLabel = el('label', 'qmg-campaign-field');
  const mapEditorText = el('span');
  const mapName = el('input');
  mapName.type = 'text';
  mapName.required = true;
  mapName.maxLength = 60;
  mapEditorLabel.append(mapEditorText, mapName);
  const saveMap = el('button', 'qmg-tabletop-button');
  saveMap.type = 'submit';
  const cancelMap = button(ctx, 'qmg-tabletop-button', '取消', () => setMapEditor(null));
  mapEditor.append(mapEditorLabel, saveMap, cancelMap);
  mapEditor.hidden = true;
  maps.append(mapsHeading, route, otherMaps, mapTools, mapEditor, mapFile);
  node.append(session, maps);

  let state;
  let busy = false;
  let sessionKey = '';
  let mapKey = '';
  let focusedMap = null;
  let activeEditor = null;

  function guard(control, locked = false) {
    if (locked) control.dataset.campaignLocked = 'true';
    else delete control.dataset.campaignLocked;
    control.disabled = busy || locked;
    return control;
  }

  function uiButton(label, run, disabled = false) {
    const control = el('button', 'qmg-tabletop-button', label);
    control.type = 'button';
    control.onclick = () => { if (!busy) void run(); };
    return guard(control, disabled);
  }

  function submitButton(label) {
    const control = el('button', 'qmg-tabletop-button', label);
    control.type = 'submit';
    return guard(control);
  }

  function field(label, input) {
    const wrap = el('label', 'qmg-campaign-field');
    wrap.append(el('span', null, label), input);
    return wrap;
  }

  function textInput(maxLength) {
    const input = el('input');
    input.type = 'text';
    input.required = true;
    input.maxLength = maxLength;
    return guard(input);
  }

  function option(value, label, selected = false) {
    const entry = el('option', null, label);
    entry.value = value;
    entry.selected = selected;
    return entry;
  }

  function submitIdentity(type, botName = '') {
    const form = el('form', 'qmg-campaign-form');
    const displayName = textInput(60);
    displayName.autocomplete = 'nickname';
    const nameField = field(type === 'createLobby' ? 'GM 显示名' : '玩家显示名', displayName);
    form.append(nameField);
    let botGm;
    if (type === 'createLobby' && botName) {
      botGm = guard(el('input'));
      botGm.type = 'checkbox';
      const choice = el('label', 'qmg-campaign-note');
      choice.append(botGm, el('span', null, ` 由 ${botName}（Bot）担任 GM`));
      const note = el('p', 'qmg-campaign-note', '此浏览器负责管理席位、开局和结束。');
      note.hidden = true;
      botGm.onchange = () => {
        nameField.hidden = botGm.checked;
        note.hidden = !botGm.checked;
        guard(displayName, botGm.checked);
      };
      form.append(choice, note);
    }
    const invite = type === 'joinLobby' ? textInput(32) : null;
    if (invite) {
      invite.autocomplete = 'off';
      invite.spellcheck = false;
      form.append(field('玩家邀请码', invite));
    }
    form.append(submitButton(invite ? '加入为玩家' : '创建候场'));
    form.onsubmit = event => {
      event.preventDefault();
      if (busy) return;
      const useBot = botGm?.checked === true;
      const name = displayName.value.trim();
      if (!useBot && !name) return;
      const payload = useBot ? { type, botGm: true } : { type, displayName: name };
      if (invite) payload.inviteCode = invite.value.trim();
      void actions.change(payload);
    };
    return form;
  }

  async function copyCode(input, feedback) {
    try {
      await navigator.clipboard.writeText(input.value);
      feedback.textContent = '已复制邀请码。';
    } catch {
      input.focus();
      input.select();
      feedback.textContent = '邀请码已选中，可以直接复制。';
    }
  }

  function invitation(code) {
    const row = el('div', 'qmg-campaign-form');
    const input = guard(el('input'));
    input.type = 'text';
    input.value = code;
    input.readOnly = true;
    input.className = 'qmg-campaign-code';
    const feedback = el('span', 'qmg-campaign-note');
    feedback.setAttribute('role', 'status');
    row.append(field('玩家邀请码', input), uiButton('复制邀请码', () => copyCode(input, feedback)), feedback);
    return row;
  }

  function memberList(campaign) {
    const list = el('ul', 'qmg-campaign-members');
    for (const member of campaign.members) {
      const item = el('li', 'qmg-campaign-member');
      const label = member.role === 'gm' ? 'GM' : '玩家';
      item.append(el('span', 'qmg-campaign-member-role', label), el('span', null, member.name));
      if (member.bot === true) item.append(el('span', 'qmg-campaign-note', '本地 Bot'));
      if (member.id === campaign.memberId) item.append(el('span', 'qmg-campaign-note', member.bot === true ? '你监管' : '你'));
      if (campaign.phase === 'lobby' && campaign.role === 'gm' && member.role === 'player') {
        const remove = uiButton('移除', () => actions.change({ type: 'removeMember', memberId: member.id }));
        remove.setAttribute('aria-label', `移除玩家 ${member.name}`);
        item.append(remove);
      }
      list.append(item);
    }
    return list;
  }

  function botSeatNote(campaign, member) {
    if (campaign.phase === 'lobby' && member.role === 'player') {
      return `开团前给 ${member.name} 分配玩家角色。开团后，可在对话中请它查看棋盘、掷骰或移动自己的棋子。`;
    }
    if (member.role === 'gm') {
      return `可以在与 ${member.name} 的对话中请它查看棋盘、切换地图或调整角色数值。`;
    }
    return `可以在与 ${member.name} 的对话中请它查看棋盘、掷骰，或移动并调整自己名下的角色。`;
  }

  function actorAssignments(campaign, playerActors) {
    const fields = el('div', 'qmg-campaign-assignments');
    const players = campaign.members.filter(member => member.role === 'player');
    for (const actor of playerActors) {
      const select = guard(el('select'));
      select.append(option('', '未分配', !actor.ownerId));
      for (const player of players) select.append(option(player.id, player.name, actor.ownerId === player.id));
      select.onchange = async () => {
        if (busy) return;
        if (!await actions.change({ type: 'assignActor', id: actor.id, memberId: select.value || null })) {
          select.value = actor.ownerId || '';
        }
      };
      fields.append(field(actor.name, select));
    }
    const section = el('section', 'qmg-campaign-assignment-block');
    section.append(el('h4', null, '分配玩家角色'), fields);
    return section;
  }

  async function confirmSession(type) {
    const starting = type === 'startSession';
    const cancelling = !starting && state.campaign.phase === 'lobby';
    const revision = state.revision;
    const accepted = await ctx.ui.confirm({
      title: starting ? '开始正式跑团？' : cancelling ? '取消本次候场？' : '结束这次跑团？',
      body: starting ? '开始后锁定 GM、玩家名单和角色归属，结束后可重新分配。'
        : cancelling ? '清空已登记的席位。地图、角色和数值会保留，可以重新选 GM。'
          : '结束后解除席位锁定。当前地图、角色和数值会保留。',
      danger: !starting,
    });
    if (accepted && !ctx.signal.aborted && !busy) await actions.change({ type }, revision);
  }

  function renderSession(campaign, playerActors) {
    const phaseNames = { sandbox: '自由布置', lobby: '候场中', active: '正式进行中' };
    const roleNames = { gm: 'GM', player: '玩家', spectator: '未入席' };
    sessionState.textContent = [phaseNames[campaign.phase], campaign.phase !== 'sandbox' && roleNames[campaign.role]].filter(Boolean).join(' · ');
    sessionBody.replaceChildren();

    if (campaign.phase === 'sandbox') {
      sessionBody.append(submitIdentity('createLobby', campaign.botName), el('p', 'qmg-campaign-note', '先由主持人创建候场，再用邀请码登记玩家和分配角色。'));
      return;
    }
    if (campaign.phase === 'lobby' && campaign.role === 'spectator') {
      sessionBody.append(submitIdentity('joinLobby'), el('p', 'qmg-campaign-note', '每位参与者使用独立浏览器配置。正式开团后，已登记的席位锁定。'));
      return;
    }
    if (campaign.role === 'spectator') {
      sessionBody.append(el('p', 'qmg-campaign-note', '本局席位已锁定。请用你登记时的浏览器配置打开跑团棋盘。'));
      return;
    }

    sessionBody.append(memberList(campaign));
    const bot = campaign.members.find(member => member.bot === true);
    if (bot) sessionBody.append(el('p', 'qmg-campaign-note', botSeatNote(campaign, bot)));
    if (campaign.phase === 'lobby' && campaign.role === 'gm') {
      if (campaign.inviteCode) sessionBody.append(invitation(campaign.inviteCode));
      if (playerActors.length) sessionBody.append(actorAssignments(campaign, playerActors));
      const commands = el('div', 'qmg-campaign-form');
      if (campaign.botName && !bot) {
        commands.append(uiButton(`让 ${campaign.botName}（Bot）入席为玩家`, () => actions.change({ type: 'addBotPlayer' })));
      }
      commands.append(
        uiButton('开始正式跑团', () => confirmSession('startSession'), !campaign.members.some(member => member.role === 'player')),
        uiButton('取消候场', () => confirmSession('endSession')),
      );
      sessionBody.append(commands);
    } else if (campaign.phase === 'lobby') {
      sessionBody.append(el('p', 'qmg-campaign-note', '等待 GM 分配角色并开团。'));
    } else if (campaign.phase === 'active' && campaign.role === 'gm') {
      const commands = el('div', 'qmg-campaign-form');
      commands.append(uiButton('结束本局', () => confirmSession('endSession')));
      sessionBody.append(commands);
    } else {
      sessionBody.append(el('p', 'qmg-campaign-note', '席位与角色归属已锁定。你可移动并调整自己名下的角色。'));
    }
  }

  function setMapEditor(editor) {
    activeEditor = editor;
    mapEditor.hidden = !editor;
    if (!editor) return;
    const label = editor.type === 'renameMap' ? '地图新名称' : editor.type === 'cloneMap' ? '备份名称'
      : editor.kind === 'temporary' ? '临时场景名称' : '主线地图名称';
    mapEditorText.textContent = label;
    mapName.value = editor.value ?? '';
    saveMap.textContent = editor.type === 'renameMap' ? '保存名称' : editor.type === 'cloneMap' ? '保存备份' : '创建地图';
    if (!busy) { mapName.focus(); mapName.select(); }
  }

  mapEditor.onsubmit = async event => {
    event.preventDefault();
    if (!activeEditor || busy || !mapName.value.trim()) return;
    const editor = activeEditor;
    const payload = { type: editor.type, name: mapName.value.trim() };
    if (editor.id) payload.id = editor.id;
    if (editor.kind) payload.kind = editor.kind;
    if (await actions.change(payload) && activeEditor === editor) setMapEditor(null);
  };

  function mapButton(map, current, editable) {
    const control = uiButton(map.name, () => actions.change({ type: 'switchMap', id: map.id }), !editable || current);
    control.classList.add('qmg-campaign-map-button');
    control.dataset.mapKind = map.kind;
    if (current) {
      control.setAttribute('aria-current', 'true');
      control.title = '当前地图';
    }
    return control;
  }

  function renderMapTools(mapList) {
    const controlRow = el('div', 'qmg-campaign-form');
    const select = guard(el('select'));
    const selected = mapList.find(map => map.id === focusedMap);
    if (selected) {
      for (const map of mapList) select.append(option(map.id, map.name, map.id === focusedMap));
      select.onchange = () => { focusedMap = select.value; if (activeEditor?.id) setMapEditor(null); renderMapTools(mapList); };
      controlRow.append(field('管理地图', select));
      const rename = uiButton('改名', () => setMapEditor({ type: 'renameMap', id: selected.id, value: selected.name }));
      const clone = uiButton('备份棋盘', () => setMapEditor({ type: 'cloneMap', id: selected.id, value: `${selected.name} 备份`.slice(0, 60) }));
      controlRow.append(rename, clone);
      if (selected.kind === 'route') {
        const routeMaps = mapList.filter(map => map.kind === 'route');
        const index = routeMaps.findIndex(map => map.id === selected.id);
        controlRow.append(
          uiButton('前移一站', () => actions.change({ type: 'reorderMap', id: selected.id, direction: -1 }), index < 1),
          uiButton('后移一站', () => actions.change({ type: 'reorderMap', id: selected.id, direction: 1 }), index >= routeMaps.length - 1),
        );
      }
    }
    const addRow = el('div', 'qmg-campaign-form');
    addRow.append(
      uiButton('添加主线地图', () => setMapEditor({ type: 'createMap', kind: 'route' })),
      uiButton('添加临时场景', () => setMapEditor({ type: 'createMap', kind: 'temporary' })),
      uiButton('导入地图 JSON', () => mapFile.click()),
    );
    mapTools.replaceChildren(addRow, controlRow);
  }

  function renderMaps(campaign, mapList) {
    const editable = campaign.phase === 'sandbox' || campaign.role === 'gm';
    maps.hidden = campaign.phase !== 'sandbox' && campaign.role === 'spectator';
    if (maps.hidden) { setMapEditor(null); return; }
    const activeMap = mapList.find(map => map.id === state.mapId);
    currentMap.textContent = activeMap ? `当前地图 · ${activeMap.name}` : '';
    route.replaceChildren(...mapList.filter(map => map.kind === 'route').map(map => {
      const station = el('li', 'qmg-campaign-station');
      station.append(mapButton(map, map.id === state.mapId, editable));
      return station;
    }));
    otherMaps.replaceChildren();
    for (const [kind, title] of [['temporary', '临时场景'], ['backup', '地图备份']]) {
      const entries = mapList.filter(map => map.kind === kind);
      if (!entries.length) continue;
      const row = el('div', 'qmg-campaign-map-group');
      const choices = el('div', 'qmg-campaign-map-options');
      choices.append(...entries.map(map => mapButton(map, map.id === state.mapId, editable)));
      row.append(el('span', 'qmg-campaign-group-label', title), choices);
      otherMaps.append(row);
    }
    mapTools.hidden = !editable;
    if (!editable) { setMapEditor(null); return; }
    if (!mapList.some(map => map.id === focusedMap)) focusedMap = activeMap?.id ?? mapList[0]?.id ?? null;
    if (activeEditor?.id && !mapList.some(map => map.id === activeEditor.id)) setMapEditor(null);
    renderMapTools(mapList);
  }

  function render(next) {
    if (!next) return;
    const previousMap = state?.mapId;
    state = next;
    const campaign = next.campaign ?? { phase: 'sandbox', role: 'spectator', members: [] };
    const playerActors = (next.actors ?? []).filter(actor => actor.role === 'player');
    const nextSessionKey = JSON.stringify([campaign, campaign.phase === 'lobby' && campaign.role === 'gm'
      ? playerActors.map(({ id, name, ownerId }) => [id, name, ownerId]) : []]);
    if (nextSessionKey !== sessionKey) {
      sessionKey = nextSessionKey;
      renderSession(campaign, playerActors);
    }
    const mapList = next.maps ?? [];
    if (previousMap && previousMap !== next.mapId) focusedMap = next.mapId;
    const nextMapKey = JSON.stringify([campaign.phase, campaign.role, next.mapId, mapList]);
    if (nextMapKey !== mapKey) {
      mapKey = nextMapKey;
      renderMaps(campaign, mapList);
    }
  }

  function setBusy(value) {
    if (busy === value) return;
    busy = value;
    for (const control of node.querySelectorAll('button, input, select')) {
      if (control === refresh) control.disabled = busy;
      else control.disabled = busy || control.dataset.campaignLocked === 'true';
    }
  }

  return { node, render, setBusy };
}

function tabletopGmScreen(ctx, actions) {
  const fields = [['scene', '场景描述'], ['branches', '剧情分支'], ['reminders', '主持提醒']];
  const blank = Object.fromEntries(fields.map(([key]) => [key, '']));
  const node = el('details', 'qmg-tabletop-panel qmg-gm-screen');
  node.hidden = true;
  const title = el('summary', null, '城主帷幕 · 仅 GM 可见');
  const body = el('div', 'qmg-gm-screen-body');
  const content = el('div', 'qmg-gm-screen-content');
  const form = el('form', 'qmg-gm-screen-form');
  form.hidden = true;
  const drafts = new Map();
  let state;
  const begin = button(ctx, 'qmg-tabletop-button', '编辑帷幕', () => {
    if (!state) return;
    const saved = state.gmScreen ?? blank;
    drafts.set(state.mapId, { base: JSON.stringify(saved), values: { ...saved } });
    show();
    inputs[0][1].focus();
  });
  const inputs = fields.map(([key, label]) => {
    const input = el('textarea');
    input.rows = 4;
    input.maxLength = 12000;
    const field = el('label', 'qmg-tabletop-field');
    field.append(el('span', null, label), input);
    form.append(field);
    input.oninput = () => {
      const draft = drafts.get(state?.mapId);
      if (draft) draft.values[key] = input.value;
    };
    return [key, input];
  });
  const save = el('button', 'qmg-tabletop-button', '保存帷幕');
  save.type = 'submit';
  const cancel = button(ctx, 'qmg-tabletop-button', '放弃草稿', () => {
    if (!state) return;
    drafts.delete(state.mapId);
    show();
  });
  const buttons = el('div', 'qmg-tabletop-controls');
  buttons.append(save, cancel);
  form.append(buttons);
  body.append(content, begin, form);
  node.append(title, body);

  function show() {
    const saved = state?.gmScreen ?? blank;
    const draft = drafts.get(state?.mapId);
    form.hidden = !draft;
    begin.hidden = Boolean(draft);
    if (draft) {
      for (const [key, input] of inputs) if (input.value !== draft.values[key]) input.value = draft.values[key];
    }
    content.hidden = Boolean(draft);
    const sections = fields.filter(([key]) => saved[key]).map(([key, label]) => {
      const section = el('section');
      section.append(el('h4', null, label), el('p', null, saved[key]));
      return section;
    });
    content.replaceChildren(...(sections.length ? sections : [el('p', 'qmg-tabletop-hint', '当前地图还没有主持资料。')]));
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (!state) return;
    const { mapId, revision } = state;
    const draft = drafts.get(mapId);
    if (!draft) return;
    if (draft.base !== JSON.stringify(state.gmScreen ?? blank)) {
      actions.report('另一页面已更新帷幕。请复制要保留的文字，再放弃草稿并重新编辑。');
      return;
    }
    if (await actions.change({ type: 'saveGmScreen', id: mapId, gmScreen: draft.values }, revision)) {
      drafts.delete(mapId);
      show();
    }
  };

  function render(next) {
    if (!Object.hasOwn(next, 'gmScreen')) {
      node.hidden = true;
      node.open = false;
      state = undefined;
      drafts.clear();
      for (const [, input] of inputs) input.value = '';
      content.replaceChildren();
      return;
    }
    const changedMap = state?.mapId !== next.mapId;
    const changedScreen = JSON.stringify(state?.gmScreen) !== JSON.stringify(next.gmScreen);
    state = next;
    node.hidden = false;
    if (changedMap || changedScreen) {
      if (drafts.has(next.mapId) || fields.some(([key]) => next.gmScreen?.[key])) node.open = true;
      show();
    }
  }

  return { node, render, setBusy(value) {
    for (const control of node.querySelectorAll('textarea, button')) control.disabled = value;
  } };
}
