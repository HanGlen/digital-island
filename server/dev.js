// 开发用：网页（改了自动刷新）和联机服务跑在同一个端口。
import { createServer } from 'node:http';
import { createServer as createVite } from 'vite';
import { attachGame } from './game.js';

const port = Number(process.env.PORT) || 5173;
const server = createServer((req, res) => vite.middlewares(req, res));
const vite = await createVite({ server: { middlewareMode: true, hmr: { server } } });
attachGame(server);
server.listen(port, () => console.log(`岛在这里：http://localhost:${port}`));
