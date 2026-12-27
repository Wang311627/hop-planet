/**
 * 生成一份可直接用于云开发联调的 scoreSubmit payload（W7e 部署验证用）
 *
 * 用法：
 *   cd server && node tools/make-score-payload.mjs > /tmp/hop-score.json
 *
 * 产物是确定性的合法 trace（全 Perfect），服务端回放应 accepted=true。
 * 仅用于联调，不参与游戏逻辑。
 */

import { buildRun, toPayload } from '../tests/helpers.js';

const payload = toPayload(buildRun({ seed: 998877, jumps: 12 }), { mode: 'endless' });
process.stdout.write(JSON.stringify(payload) + '\n');
