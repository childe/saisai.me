import test from 'node:test';
import assert from 'node:assert/strict';
import { TASKS, CHAPTERS, evaluateTask, remainingPalette, goalText, chapterIndex } from '../lib/tasks.js';
import { settle } from '../lib/engine.js';
import { createDamage } from '../lib/damage.js';
import { addPart } from '../lib/circuit.js';
import { build } from './helpers.js';

const T = id => TASKS.find(t => t.id === id);
const run = (id, c, progress = T(id).initProgress()) => evaluateTask(T(id), progress, settle(c, createDamage()));

test('remainingPalette counts non-preset parts on canvas', () => {
  const t = T(1);
  let c = t.preset();
  assert.deepEqual(remainingPalette(t, c), { battery: 1, lamp: 1 });
  c = addPart(c, 'lamp', 5, 5).circuit;
  assert.deepEqual(remainingPalette(t, c), { battery: 1, lamp: 0 });
  assert.deepEqual(remainingPalette(T(4), T(4).preset()), {});
});

test('chapters and ids line up', () => {
  assert.equal(CHAPTERS.length, 9);
  assert.deepEqual(CHAPTERS.map(c => c.name), ['认识元件', '串联与并联', '电表', '混联', '单刀双掷开关', '逻辑与加法器', '电容与定时', '音乐转轮', '猜模块']);
  assert.ok(TASKS.every(t => t.chapter >= 1 && t.chapter <= 9));
  assert.equal(new Set(TASKS.map(t => t.id)).size, TASKS.length);
  // 章内顺序按文件数组顺序，章与章之间递增
  assert.deepEqual(TASKS.map(t => t.chapter), [...TASKS.map(t => t.chapter)].sort((a, b) => a - b));
});

test('tasks in curriculum order', () => {
  assert.deepEqual(TASKS.map(t => t.name), ['点亮一盏灯', '加个开关', '门铃', '让风扇反转', '让 LED 亮起来', '保险丝救场',
    '串联和并联', '电池的串联和并联', '一个亮一个灭', '保险箱', '前门后门', '总开关',
    '量一量', '串联电流', '串联分压', '并联干路', '精确调电流', 'LED 能受多大电流', '断开的地方', '哪盏灯坏了', '哪根线断了',
    '主灯和小灯', '混联电流', '越灭越亮', '防盗报警', '一盏调光一盏不变', '一亮一暗',
    '楼梯灯', '失灵的开关', '红绿灯', '两档风扇',
    '认识数字显示器', '半加器', '认识继电器', '继电器非门', '继电器与门', '继电器或门', '自制电铃', '全加器', '会记住的继电器', '按一下换一下', '0 1 2 转圈圈', '按钮计数器',
    '会存电的电容', '延时关灯', '自己闪的灯', '自动红绿灯', '能调亮度的闪光灯',
    '磁铁开关', '转一圈响一次', '唱 1 2 3', '倒着唱', '一圈响两次', '两只老虎',
    '通不通', '正着反着', '谁有电', '慢慢变', '怕磁铁', '四只脚']);
  assert.deepEqual(TASKS.map(t => t.id), [1, 2, 3, 4, 5, 25, 6, 49, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 48, 21, 22, 17, 18, 19, 28, 20, 38,
    24, 23, 26, 27, 30, 31, 32, 33, 34, 35, 36, 37, 39, 40, 41, 42, 43, 44, 45, 46, 47,
    50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61]);
  const per = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => TASKS.filter(t => t.chapter === n).length);
  assert.deepEqual(per, [6, 6, 9, 6, 4, 12, 5, 6, 6]);
});

test('existing tasks keep curriculum ids and names', () => {
  const names = Object.fromEntries(TASKS.map(t => [t.id, t.name]));
  assert.deepEqual(names, { 1: '点亮一盏灯', 2: '加个开关', 3: '门铃', 4: '让风扇反转', 5: '让 LED 亮起来',
    6: '串联和并联', 49: '电池的串联和并联', 7: '一个亮一个灭', 8: '保险箱', 9: '前门后门', 10: '总开关', 11: '量一量', 12: '串联电流', 13: '串联分压', 14: '并联干路', 15: '精确调电流', 16: 'LED 能受多大电流',
    17: '主灯和小灯', 18: '混联电流', 19: '越灭越亮', 20: '一盏调光一盏不变',
    21: '哪盏灯坏了', 22: '哪根线断了', 23: '失灵的开关', 24: '楼梯灯', 25: '保险丝救场', 26: '红绿灯', 27: '两档风扇', 28: '防盗报警', 48: '断开的地方',
    30: '认识数字显示器', 31: '半加器', 32: '认识继电器', 33: '继电器非门', 34: '继电器与门', 35: '继电器或门',
    36: '自制电铃', 37: '全加器', 38: '一亮一暗', 39: '会记住的继电器', 40: '按一下换一下', 41: '0 1 2 转圈圈', 42: '按钮计数器', 43: '会存电的电容', 44: '延时关灯', 45: '自己闪的灯', 46: '自动红绿灯', 47: '能调亮度的闪光灯',
    50: '磁铁开关', 51: '转一圈响一次', 52: '唱 1 2 3', 53: '倒着唱', 54: '一圈响两次', 55: '两只老虎',
    56: '通不通', 57: '正着反着', 58: '谁有电', 59: '慢慢变', 60: '怕磁铁', 61: '四只脚' });
});

test('task 25 preset: battery (9,12), lamp (9,5)', () => {
  const c = T(25).preset();
  const at = type => c.parts.find(p => p.type === type);
  assert.deepEqual([at('battery').x, at('battery').y], [9, 12]);
  assert.deepEqual([at('lamp').x, at('lamp').y], [9, 5]);
});

test('goalText takes string or function goals; chapterIndex counts within chapter', () => {
  assert.equal(goalText(T(1), null), '让灯亮起来');
  assert.equal(goalText({ goal: v => `第 ${v} 题` }, 3), '第 3 题');
  assert.equal(chapterIndex(T(1)), 1);
  assert.equal(chapterIndex(T(5)), 5);
  assert.equal(chapterIndex(T(6)), 1);
  assert.equal(chapterIndex(T(24)), 1);
  assert.equal(chapterIndex(T(23)), 2);
  assert.equal(chapterIndex(T(25)), 6);
  assert.equal(chapterIndex(T(38)), 6);
  assert.equal(chapterIndex(T(28)), 4);
});
