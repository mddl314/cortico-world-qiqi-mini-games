"""Validate a Cortico character import and scene plan without writing to the board."""

import argparse
import json
from pathlib import Path


ROLES = {"player", "npc", "monster"}
TERRAINS = {"plain", "grass", "forest", "water", "rock", "sand", "road", "wall", "swamp", "snow"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def valid_text(value, limit):
    return isinstance(value, str) and bool(value.strip()) and len(value.encode("utf-16-le")) // 2 <= limit


def valid_integer(value, lower, upper):
    return type(value) is int and lower <= value <= upper


def validate(actors, scene):
    require(isinstance(actors, list) and 1 <= len(actors) <= 120, "角色表须含 1–120 个角色。")
    names = set()
    for index, actor in enumerate(actors, 1):
        require(isinstance(actor, dict), f"第 {index} 个角色须为对象。")
        name = actor.get("name")
        require(valid_text(name, 60), f"第 {index} 个角色缺少有效姓名。")
        name = name.strip()
        require(name not in names, f"角色名重复：{name}")
        names.add(name)
        role = actor.get("role")
        require(isinstance(role, str) and role in ROLES, f"角色 {name} 的类型无效。")
        attrs = actor.get("attributes", {})
        require(isinstance(attrs, dict) and len(attrs) <= 40, f"角色 {name} 的属性须为对象，至多 40 项。")
        for key, value in attrs.items():
            require(valid_text(key, 60), f"角色 {name} 有空属性名或属性名过长。")
            require(type(value) in {str, int, float, bool}, f"角色 {name} 的属性 {key} 不是标量。")
            require(len(str(value).encode("utf-16-le")) // 2 <= 500, f"角色 {name} 的属性 {key} 过长。")

    require(isinstance(scene, dict), "地图须为对象。")
    width, height = scene.get("width"), scene.get("height")
    require(valid_integer(width, 1, 80) and valid_integer(height, 1, 80), "地图行列均须为 1–80 的整数。")

    def point(item):
        require(isinstance(item, dict), "坐标须为包含 x 和 y 的对象。")
        x, y = item.get("x"), item.get("y")
        require(valid_integer(x, 0, width - 1) and valid_integer(y, 0, height - 1), f"坐标越界：({x}, {y})")
        return x, y

    terrain, tokens = scene.get("terrain", []), scene.get("tokens", [])
    require(isinstance(terrain, list) and isinstance(tokens, list), "terrain 和 tokens 须为数组。")
    painted = set()
    for brush in terrain:
        require(isinstance(brush, dict), "地形批次须为对象。")
        kind, cells = brush.get("kind"), brush.get("cells")
        require(isinstance(kind, str) and kind in TERRAINS, f"未知地形：{kind}")
        require(isinstance(cells, list) and bool(cells), f"地形 {kind} 缺少格子。")
        for cell in cells:
            coordinate = point(cell)
            require(coordinate not in painted, f"地形格重复：{coordinate}")
            painted.add(coordinate)
    placed = set()
    for token in tokens:
        point(token)
        name = token.get("name")
        require(isinstance(name, str) and name in names, f"棋子未匹配角色：{name}")
        require(name not in placed, f"同一角色被摆放了多次：{name}")
        placed.add(name)
    return len(actors), width, height, len(painted), len(placed)


def read_json(path):
    def reject_constant(value):
        raise ValueError(f"JSON 不允许使用 {value}。")

    return json.loads(path.read_text(encoding="utf-8-sig"), parse_constant=reject_constant)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("actors", type=Path)
    parser.add_argument("scene", type=Path)
    args = parser.parse_args()
    try:
        actors, width, height, painted, placed = validate(read_json(args.actors), read_json(args.scene))
    except (ValueError, OSError) as error:
        parser.exit(1, f"{error}\n")
    print(f"校验通过：{actors} 个角色，{width}×{height} 棋盘，{painted} 个地形格，{placed} 枚棋子。")


if __name__ == "__main__":
    main()
