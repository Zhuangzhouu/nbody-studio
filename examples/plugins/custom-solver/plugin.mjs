registerPlugin({
  activate(ctx) {
    ctx.register('solver', 'velocity-verlet-custom');
    ctx.register('force-model', 'inverse-square-softened');
    ctx.notify('自定义求解器能力已登记（沙箱不直接修改核心物理对象）');
  },
  deactivate(ctx) {
    ctx.notify('自定义求解器已停用', 'warn');
  },
});
