registerPlugin({
  activate(ctx) {
    const cfg = ctx.getConfig();
    ctx.notify(`Hello World 已激活，问候语：${cfg.greeting ?? 'Hello, N-Body!'}`);
    ctx.saveConfig({ ...cfg, activatedAt: new Date().toISOString() });
    ctx.saveState({ activations: (ctx.loadState().activations ?? 0) + 1 });
  },
  deactivate(ctx) {
    ctx.notify('Hello World 已停用', 'warn');
  },
  onEvent(payload, ctx) {
    if (payload?.type === 'events') ctx.notify(`收到 ${payload.payload?.length ?? 0} 条演化事件`);
  },
});
