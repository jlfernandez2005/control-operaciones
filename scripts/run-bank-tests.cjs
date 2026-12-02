// Use the same interpreter as SISFIA's financial worker when configured.
const { spawnSync } = require('node:child_process');
const python = process.env.FINANCE_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const result = spawnSync(python, ['tests/bank_tabular_test.py'], { stdio: 'inherit', shell: false });
if (result.error) {
  console.error('No se pudo ejecutar Python. Configura FINANCE_PYTHON:', result.error.message);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
