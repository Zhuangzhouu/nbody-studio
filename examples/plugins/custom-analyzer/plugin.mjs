registerPlugin({
  activate(ctx) {
    ctx.register('analyzer', '能量漂移分级统计');
    ctx.register('chart', '漂移直方图');
    const run = ctx.getRunState();
    ctx.saveState({ activateStep: run?.diagnostics?.step ?? 0 });
    ctx.notify('自定义分析器已注册');
  },
});
