/** 入口：装载样式并启动应用。 */
import './styles/main.css';
import { boot } from './ui/app';
import { registerPWA } from './pwa';

void boot();
registerPWA();
