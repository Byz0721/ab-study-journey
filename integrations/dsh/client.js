window.__ModuleLoader__.load({
  id: 'dsh-ab-study-journey',
  factory(require) {
    const React = require('react');
    const { createElement: h, useEffect, useRef, useState } = React;
    const id = 'dsh-ab-study-journey';
    const kind = 'ab-study-journey';
    const title = '阿B的学习之旅';
    const route = '/api/ab-study-journey';
    const fetchWorkbench = (options) => {
      const transport = globalThis.__DSH_TRANSPORT__;
      return typeof transport?.fetch === 'function' ? transport.fetch(route, options) : window.fetch(route, options);
    };

    function Pane({ sendPrompt, viewId, useTabInfo }) {
      const { tab } = useTabInfo();
      const frame = useRef(null);
      const visible = useRef(tab.visible);
      visible.current = tab.visible;
      const [error, setError] = useState('');
      const [attempt, setAttempt] = useState(0);

      useEffect(() => {
        const timeout = setTimeout(() => setError('工作台未完成初始化'), 15_000);
        const media = matchMedia('(prefers-color-scheme: dark)');
        const theme = () => document.documentElement.dataset.theme === 'dark' || media.matches ? 'dark' : 'light';
        const notifyTheme = () => frame.current?.contentWindow?.postMessage({
          jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: theme() },
        }, '*');
        const observer = new MutationObserver(notifyTheme);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        media.addEventListener('change', notifyTheme);
        async function onFrameMessage(event) {
          if (event.source !== frame.current?.contentWindow || event.origin !== 'null') return;
          const request = event.data;
          if (request?.jsonrpc !== '2.0' || !('id' in request)) return;
          const params = request.params ?? {};
          const reply = { jsonrpc: '2.0', id: request.id };
          try {
            switch (request.method) {
              case 'ui/initialize':
                clearTimeout(timeout);
                reply.result = {
                  protocolVersion: params.protocolVersion,
                  hostInfo: { name: 'DeepSeek Harness', version: '0.2.2' },
                  hostCapabilities: { serverTools: {}, message: { text: {} }, experimental: { 'studyjourney/dsh': {} } },
                  hostContext: { theme: theme(), displayMode: 'fullscreen', availableDisplayModes: ['fullscreen'] },
                };
                break;
              case 'tools/call': {
                const response = await fetchWorkbench({
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: params.name,
                    arguments: params.name === 'app_get_study_visual'
                      ? { ...params.arguments, view_id: viewId }
                      : params.arguments ?? {},
                  }),
                });
                const payload = await response.json();
                if (!response.ok || payload.error) throw new Error(payload.error ?? '工作台调用失败');
                reply.result = { content: [], structuredContent: payload.result };
                break;
              }
              case 'ui/message': {
                if (!visible.current || params.role !== 'user' || params.content?.length !== 1 ||
                    params.content[0].type !== 'text' || typeof params.content[0].text !== 'string' ||
                    !params.content[0].text.trim()) throw new Error('请在当前聊天的工作台里发送');
                const accepted = await sendPrompt(params.content[0].text, tab.signal);
                reply.result = { isError: !accepted };
                break;
              }
              default:
                reply.error = { code: -32601, message: '工作台不支持此操作' };
            }
          } catch (failure) {
            reply.error = { code: -32000, message: failure.message };
          }
          if (event.source === frame.current?.contentWindow) event.source.postMessage(reply, '*');
        }
        window.addEventListener('message', onFrameMessage);
        return () => {
          clearTimeout(timeout);
          window.removeEventListener('message', onFrameMessage);
          media.removeEventListener('change', notifyTheme);
          observer.disconnect();
        };
      }, [sendPrompt, tab.signal, viewId, attempt]);

      if (error) return h('div', { role: 'alert', style: { padding: 16 } },
        error, h('button', { onClick: () => { setError(''); setAttempt((value) => value + 1); } }, '重试'));
      return h('iframe', {
        key: attempt,
        ref: frame,
        title,
        src: route,
        sandbox: 'allow-scripts',
        style: { display: 'block', border: 0, width: '100%', height: '100%', minHeight: 0 },
      });
    }

    function apply(ctx) {
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id, kind, priority: 'extension', keepMounted: true, title: () => title,
        guide: [{ id: 'open', order: 40, title: () => title, description: () => '课件阅读、批量复习与错题笔记' }],
      }));
      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () =>
        ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: id,
          inject: (sessionId) => ({
            viewId: String(sessionId),
            sendPrompt: async (text, signal) => {
              const visualHint = `\n\n【DSH 工作台配图】本次会话的 view_id 为 ${sessionId}。需要配图时，优先引用原课件页图与页码。关系或流程用 publish_study_visual(kind="diagram")，数值点用 publish_study_visual(kind="plot")。本机绘制并显示在右侧工作台。仅有文字模型时先读 MCP 返回的课件文本，图中无法核实的信息要明确说明；无法取到数据时用公式、表格或文字说明。`;
              const content = [{ type: 'text', text: text + visualHint }];
              return ctx.sessions.using(sessionId, { source: 'studyjourney', signal }, async ({ binding }) => {
                const result = await binding.session.prompt(content, 'queue', signal, crypto.randomUUID());
                return result.ok;
              });
            },
          }),
        }, Pane)));
    }

    return { apply, inject: ['sidebarRightTabs', 'slots', 'sessions'] };
  },
});
