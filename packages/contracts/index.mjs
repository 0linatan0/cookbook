import {z} from 'zod';

export class AppError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
const line = z.string().trim().max(500);
export const recipeContent = z.object({
  name: z.string().trim().min(1).max(80),
  items: z.array(z.tuple([z.string().trim().min(1).max(120),line])).max(100),
  categories: z.array(z.enum(['早餐','正餐','面食','点心'])).max(4).default([]),
  prep: z.array(line).max(30).default([]),
  tips: z.array(line).max(30).default([]),
  expandOriginal: z.boolean().optional(),
  raw: z.string().max(80000).default(''),
});
export const sourceInput = z.object({
  url: z.string().trim().max(80000).default(''),
  selectedUrl: z.string().trim().max(4096).optional(),
  text: z.string().max(80000).default(''),
  sample: z.boolean().default(false),
});
const duplicateChoice=z.union([
  z.object({name:z.string().min(1).max(80),attach:z.string().uuid()}),
  z.object({name:z.string().min(1).max(80),separate:z.literal(true)})
]);
export const importInput = sourceInput.extend({duplicateChoices:z.array(duplicateChoice).max(30).optional(),entries:z.array(recipeContent).min(1).max(30),targetRecipeId:z.string().uuid().nullable().default(null)});
export const entryInput = z.object({
  recipeId:z.string().uuid(),day:z.string(),versionId:z.string().uuid().optional(),again:z.boolean().default(false),
});
export const entryEdit = z.object({
  revision:z.number().int().positive(),day:z.string(),note:z.string().trim().max(10000),
  tags:z.array(z.enum(['好吃','省事','费工'])).max(3),photoIds:z.array(z.string().uuid()).max(8),
});
export const adoptInput = z.object({versionId:z.string().uuid(),revision:z.number().int().positive()});
export const normalize = text => text.normalize('NFKC').trim().toLocaleLowerCase();
export function localDay(timeZone = 'Asia/Shanghai') {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=type=>parts.find(p=>p.type===type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function validateDay(day,timeZone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number(day.slice(0,4))<1900) throw new AppError(400,'请选择实际下厨日期。');
  const value=new Date(day+'T12:00:00Z');
  if (!Number.isFinite(value.getTime()) || value.toISOString().slice(0,10)!==day || day>localDay(timeZone)) throw new AppError(400,'下厨日期需要是今天或之前的有效日期。');
}
export function canonicalSource(raw) {
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch { throw new AppError(400,'请填写完整的原帖链接。'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new AppError(400,'原帖需要是 http 或 https 链接。');
  // 部分 App 在片段中编码笔记路由，保留它才能打开原帖。
  for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key);
  return url.href;
}
