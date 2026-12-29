registerPlugin({
  activate(ctx) {
    ctx.register('panel', '能量守衡速览', { section: 'analysis' });
    ctx.register('toolbar', '统计当前场景');
    ctx.register('shortcut', 'Ctrl+Shift+E');
    ctx.notify('已注册自定义面板、工具栏按钮与快捷键');
  },
  onEvent(payload, ctx) {
    if (payload?.type === 'events' && ctx.hasPermission('ui:panel')) {
      ctx.saveState({ lastEventAt: new Date().toISOString() });
    }
  },
});
