import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

export const inject = ['connection', 'mcpManager'];

const route = '/api/ab-study-journey';

function startWorkbench(config) {
  const child = spawn(config.python, [config.worker], {
    cwd: config.cwd,
    env: { ...process.env, ...config.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  let sequence = 0;
  let stopped = false;
  const pending = new Map();

  function complete(id, error, result) {
    const item = pending.get(id);
    if (!item) return;
    pending.delete(id);
    clearTimeout(item.timer);
    if (error) item.reject(new Error(error));
    else item.resolve(result);
  }
  function disconnect() {
    stopped = true;
    for (const id of pending.keys()) complete(id, '学习工作台后端已断开');
  }

  child.on('error', disconnect);
  child.on('exit', disconnect);
  child.stdin.on('error', disconnect);
  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const message = JSON.parse(line);
      complete(message.id, message.error, message.result);
    } catch {
      disconnect();
      child.kill();
    }
  });

  return {
    get stopped() { return stopped; },
    call(name, args) {
      if (stopped) throw new Error('学习工作台后端未连接');
      if (pending.size >= 32) throw new Error('工作台正忙，请稍后重试');
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => complete(id, '工作台操作超时'), 175_000);
        pending.set(id, { timer, resolve, reject });
        child.stdin.write(JSON.stringify({ id, name, arguments: args }) + '\n');
      });
    },
    close() {
      disconnect();
      child.kill();
    },
  };
}

export function apply(ctx, config) {
  if (!ctx.mcpManager.list().some((server) => server.name === 'ab_study_journey')) {
    ctx.mcpManager.register('ab_study_journey', {
      transport: 'stdio',
      command: config.python,
      args: [config.server],
      cwd: config.cwd,
      env: config.env,
      startupTimeoutMs: 120_000,
      toolCallTimeoutMs: 180_000,
    });
  }
  let worker;
  ctx.effect(() => () => worker?.close());
  ctx.connection.fetch.register({
    path: route,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        if (request.method === 'GET') {
          return new Response(await readFile(config.html, 'utf8'), {
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'",
            },
          });
        }
        const { name, arguments: args } = await request.json();
        if (typeof name !== 'string' || !/^app_[a-z_]+$/.test(name) ||
            !args || typeof args !== 'object' || Array.isArray(args)) {
          return Response.json({ error: '无效的工作台操作' }, { status: 400 });
        }
        if (!worker || worker.stopped) worker = startWorkbench(config);
        return Response.json({ result: await worker.call(name, args) });
      } catch (error) {
        return Response.json({ error: error.message }, { status: 400 });
      }
    },
  });
}
