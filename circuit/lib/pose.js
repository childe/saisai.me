// 机械元件的实际姿态：绘制、命中、拖动、距离判断都只从这里取位置和朝向，不直接读粘住磁铁的 x, y。

// 磁铁绑定的转轮；没绑定、转轮不存在或不是转轮时返回 null（当作自由磁铁）。
export function boundWheel(circuit, part) {
  if (part?.type !== 'magnet') return null;
  const id = part.params?.wheel;
  if (!id) return null;
  const w = circuit.parts.find(q => q.id === id);
  return w && w.type === 'wheel' ? w : null;
}

const angleOf = (mech, id) => {
  const a = mech?.angle?.[id];
  return Number.isFinite(a) ? a : 0;
};

// 实际姿态 { x, y, deg }：x, y 单位格，deg 是画面上顺时针的度数（0 = 指向 +x）。
export function mechPose(circuit, mech, part) {
  const rotDeg = (part.rot ?? 0) * 90;
  if (part.type === 'wheel') return { x: part.x, y: part.y, deg: angleOf(mech, part.id) };
  const w = boundWheel(circuit, part);
  if (w) {
    const A = angleOf(mech, w.id);
    const r = Number(part.params.r) || 0;
    const th = ((Number(part.params.ang) || 0) + A) * Math.PI / 180;
    return { x: w.x + r * Math.cos(th), y: w.y + r * Math.sin(th), deg: rotDeg + A };
  }
  return { x: part.x, y: part.y, deg: rotDeg };
}
