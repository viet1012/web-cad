import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isLocalHost } from '../src/ai/host.ts'

test('phân biệt máy nội bộ với bên ngoài', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]', '10.1.2.3', '192.168.1.5', '172.16.0.1', 'may-ai', 'ai.local', '[fd00::1]']) assert.ok(isLocalHost(h), h)
  for (const h of ['api.anthropic.com', 'api.openai.com', '172.32.0.1', '8.8.8.8', '10.example.com', 'localhost.evil.com', '127.0.0.1.evil.com', '[2001:db8::1]', 'fd.example.com'])
    assert.ok(!isLocalHost(h), h)
})
