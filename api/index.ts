import { createVerifeastApp } from '../server/app.ts';

const appPromise = createVerifeastApp({
  withVite: false,
  serveStatic: false,
});

export default async function handler(req: any, res: any) {
  const app = await appPromise;
  return app(req, res);
}
