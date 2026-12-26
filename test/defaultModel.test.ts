import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { installDefaultModel } from '../src/ai/defaultModel.ts'
// Gói đầy đủ cần trình duyệt; phần lưu cấu hình thì chạy được trong Node.
import * as store from '../node_modules/@mlightcad/cad-llm-plugin/lib/storage/AcApLlmConfigStore.js'

const env = { url: 'http://127.0.0.1:1234/v1', model: 'openai/gpt-oss-20b', context: '32768' }
const active = async () => store.acapLlmResolveActiveSettings(await store.acapLlmLoadConfig())

beforeEach(() => {
  const data = new Map<string, string>()
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) } })
})

test('máy chưa cấu hình AI thì dùng ngay mô hình trong .env', async () => {
  await installDefaultModel(store, env)
  const now = await active()
  assert.deepEqual([now.baseUrl, now.model, now.protocol], [env.url, env.model, 'openai-chat'])
  assert.ok(now.apiKey, 'thiếu khoá thì Agents không cho gửi')
  assert.equal((await store.acapLlmLoadConfig()).providers[0].models?.[0].contextWindow, 32768)
})

test('không có .env thì giữ nguyên', async () => {
  await installDefaultModel(store, {})
  assert.deepEqual((await store.acapLlmLoadConfig()).providers, [])
})

test('đang dùng mô hình khác đã có khoá thì không tự đổi', async () => {
  const mine = { ...store.acapLlmCreateBuiltinProvider('openai'), apiKey: 'khoa-gia' }
  await store.acapLlmSaveConfig(store.acapLlmUpsertProvider(store.acapLlmCreateDefaultConfig(), mine))
  await installDefaultModel(store, env)
  assert.equal((await active()).provider, 'openai')
  assert.equal((await store.acapLlmLoadConfig()).providers.length, 2)
})

test('người dùng đã xoá thì không thêm lại, đổi .env thì cập nhật', async () => {
  await installDefaultModel(store, env)
  await store.acapLlmSaveConfig(store.acapLlmRemoveProvider(await store.acapLlmLoadConfig(), 'local-ai'))
  await installDefaultModel(store, env)
  assert.deepEqual((await store.acapLlmLoadConfig()).providers, [])
  await installDefaultModel(store, { ...env, model: 'mo-hinh-moi' })
  assert.equal((await active()).model, 'mo-hinh-moi')
})
