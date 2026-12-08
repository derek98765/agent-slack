import { type AgentEngine, type ProviderSetup, type SetupProviders } from 'shared';
import { codexBinary } from './codexRunner.ts';
import { enginesInfo } from './engines.ts';
import { geminiBinary } from './geminiRunner.ts';
import { grokBinary } from './grokRunner.ts';
import { mindsBinary } from './minds.ts';
import { museBinary } from './museRunner.ts';
import { claudeSetupStatus, providerCommands, SETUP_MODELS } from './setupProviders.ts';

const engines = enginesInfo({ fresh: true });
function status(engine: Exclude<AgentEngine, 'claude'>, installed: boolean): ProviderSetup {
  const info = engines[engine];
  const state = info?.available ? 'ready' : installed ? 'sign-in-needed' : 'not-installed';
  const models = info && 'models' in info ? info.models : [];
  const recommended = engine === 'codex' ? SETUP_MODELS.codex : null;
  return { state, models, recommended, ...providerCommands(engine) };
}
const result: SetupProviders = {
  claude: claudeSetupStatus(),
  codex: status('codex', !!codexBinary()),
  gemini: status('gemini', !!geminiBinary()),
  grok: status('grok', !!grokBinary()),
  muse: status('muse', !!museBinary()),
  minds: status('minds', !!mindsBinary()),
};

process.stdout.write(JSON.stringify(result));
