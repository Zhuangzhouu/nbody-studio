registerPlugin({
  activate(ctx) {
    // 受控声明：宿主校验后经物理 Worker 注入为真实 ForceSolver / 积分器覆盖
    ctx.register('force-model', 'inverse-power-2.6', {
      kernel: 'inverse-power',
      exponent: 2.6,
      maxBodies: 64,
    });
    ctx.register('solver', 'velocity-verlet-custom', {
      integrator: 'verlet',
    });
    ctx.notify('自定义力核（幂指数 2.6）与积分器已登记，可在「物理内核」页启用');
  },
  deactivate(ctx) {
    ctx.notify('自定义求解器已停用', 'warn');
  },
});
