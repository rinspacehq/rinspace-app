import { request } from '../inner/api.ts';

type Balance = { available: string; reserved: string; restricted: string };
export type Summary = { ordinary: Balance; bound: Balance };

export const statementFilters = ['all', 'recharge', 'spend', 'received', 'conversion', 'refund', 'ai'] as const;
export type StatementFilter = typeof statementFilters[number];

export type Statement = {
  id: string;
  perspective: string;
  quantity: string;
  unit: 'SG' | 'SG_BOUND';
  state: string;
  createdAt: string;
  title?: string;
  amountFen?: string;
};

const prefix = '/api/mobile/wallet/v1';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const integer = /^(?:0|[1-9][0-9]{0,18})$/;

function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unreadable wallet data');
  return value as Record<string, unknown>;
}

function quantity(value: unknown) {
  if (typeof value !== 'string' || !integer.test(value)) throw new Error('Invalid wallet quantity');
  return value;
}

function balance(raw: unknown): Balance {
  const value = object(raw);
  return { available: quantity(value.available), reserved: quantity(value.reserved), restricted: quantity(value.restricted) };
}

export function parseSummary(raw: unknown): Summary {
  const value = object(raw);
  return { ordinary: balance(value.ordinary), bound: balance(value.bound) };
}

export function parseStatement(raw: unknown): Statement {
  const value = object(raw);
  const operation = object(value.operation);
  const unit = value.unit;
  if (typeof operation.operation_id !== 'string' || !uuid.test(operation.operation_id) ||
      typeof operation.state !== 'string' || typeof operation.created_at !== 'string' ||
      !Number.isFinite(Date.parse(operation.created_at)) ||
      typeof value.perspective !== 'string' || (unit !== 'SG' && unit !== 'SG_BOUND')) throw new Error('Unreadable statement');
  const content = value.content ? object(value.content) : undefined;
  return {
    id: operation.operation_id, perspective: value.perspective, quantity: quantity(value.quantity),
    unit, state: operation.state, createdAt: operation.created_at, title: typeof content?.title === 'string' ? content.title : undefined,
    amountFen: value.amount_fen === undefined ? undefined : quantity(value.amount_fen),
  };
}

export async function walletSummary(token: string, signal: AbortSignal) {
  return parseSummary(await request<unknown>(prefix + '/summary', { signal }, token));
}

export async function walletStatements(token: string, filter: StatementFilter, cursor: string | undefined, signal: AbortSignal) {
  const params = new URLSearchParams({ type: filter, limit: '20' });
  if (cursor) params.set('cursor', cursor);
  const page = object(await request<unknown>(`${prefix}/transactions?${params}`, { signal }, token));
  if (!Array.isArray(page.items) || page.items.length > 20) throw new Error('Unreadable statements');
  const next = page.next_cursor;
  if (next !== undefined && (typeof next !== 'string' || !/^[A-Za-z0-9_-]{16,2048}$/.test(next))) throw new Error('Unreadable cursor');
  return { items: page.items.map(parseStatement), next };
}

export async function walletReceipt(token: string, id: string, signal: AbortSignal) {
  if (!uuid.test(id)) throw new Error('Invalid receipt');
  const value = parseStatement(await request<unknown>(`${prefix}/operations/${id}`, { signal }, token));
  if (value.id !== id) throw new Error('Receipt mismatch');
  return value;
}

export const groupQuantity = (value: string) => value.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const yuanFromFen = (value: string) => {
  const padded = value.padStart(3, '0');
  return '¥' + groupQuantity(padded.slice(0, -2)) + '.' + padded.slice(-2);
};

export function sponsorFen(raw: string) {
  const amount = raw.trim();
  if (!/^[1-9]\d{0,4}$/.test(amount)) return;
  const yuan = Number(amount);
  if (yuan <= 10_000) return yuan * 100;
}
