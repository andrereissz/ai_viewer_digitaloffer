import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

const DEFAULT_DIGITALOFFER_BASE_URL = 'http://191.252.205.42';

let envCarregado = false;

function carregarArquivoEnv(nomeArquivo, override = false) {
  const caminhoCompleto = path.resolve(process.cwd(), nomeArquivo);
  if (!fs.existsSync(caminhoCompleto)) {
    return;
  }

  dotenv.config({
    path: caminhoCompleto,
    override,
    quiet: true,
  });
}

function carregarEnv() {
  if (envCarregado) {
    return;
  }

  carregarArquivoEnv('.env');
  carregarArquivoEnv('.env.local', true);
  envCarregado = true;
}

function lerTextoEnv(nomeVariavel, valorPadrao = '') {
  return String(process.env[nomeVariavel] ?? valorPadrao).trim();
}

carregarEnv();

const PORT = lerTextoEnv('PORT', '3001');
const DIGITALOFFER_BASE_URL = lerTextoEnv('DIGITALOFFER_BASE_URL', DEFAULT_DIGITALOFFER_BASE_URL).replace(/\/+$/, '');
const DIGITALOFFER_TOKEN = lerTextoEnv('DIGITALOFFER_TOKEN');
const DIGITALOFFER_STORE_ID = lerTextoEnv('DIGITALOFFER_STORE_ID');
const DIGITALOFFER_USERNAME = lerTextoEnv('DIGITALOFFER_USERNAME');
const DIGITALOFFER_PASSWORD = lerTextoEnv('DIGITALOFFER_PASSWORD');
const OPENAI_API_KEY = lerTextoEnv('OPENAI_API_KEY');

export { carregarEnv, PORT, DIGITALOFFER_BASE_URL, DIGITALOFFER_TOKEN, DIGITALOFFER_STORE_ID, DIGITALOFFER_USERNAME, DIGITALOFFER_PASSWORD, OPENAI_API_KEY };
