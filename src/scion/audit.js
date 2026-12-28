import fs from 'node:fs';
import path from 'node:path';

/**
 * Writes auditable SCION run artifacts under data/runs/<run_id>/.
 */
export function writeRunArtifacts(runsDir, runId, artifacts) {
  const dir = path.join(runsDir, runId);
  fs.mkdirSync(dir, { recursive: true });
  const written = {};
  for (const [filename, content] of Object.entries(artifacts)) {
    const filePath = path.join(dir, filename);
    const data = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
    fs.writeFileSync(filePath, data, 'utf8');
    written[filename] = filePath;
  }
  return { dir, written };
}
