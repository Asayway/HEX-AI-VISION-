import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let pythonProc: ChildProcess | null = null;
let autoSpawnAttempted = false;
let autoSpawnNote = 'ยังไม่ได้ตรวจสอบ Python OpenCV Service';

function findPythonExecutable(): string | null {
  const venvUnix = path.resolve(process.cwd(), 'python_ai_engine/.venv/bin/python');
  const venvWin = path.resolve(process.cwd(), 'python_ai_engine/.venv/Scripts/python.exe');
  if (fs.existsSync(venvUnix)) return venvUnix;
  if (fs.existsSync(venvWin)) return venvWin;
  return 'python3';
}

function checkPythonDepsReady(pythonBin: string): boolean {
  try {
    execFileSync(pythonBin, ['-c', 'import cv2, fastapi, uvicorn'], {
      stdio: 'ignore',
      timeout: 3000,
    });
    return true;
  } catch {
    return false;
  }
}

export async function probePythonHealth(
  baseUrl = process.env.PYTHON_AI_ENGINE_URL || 'http://127.0.0.1:8000'
): Promise<{
  connected: boolean;
  engine: string | null;
  opencvVersion: string | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const resp = await fetch(`${baseUrl.replace(/\/+$/, '')}/health`, {
      signal: controller.signal,
      redirect: 'manual',
    });
    if (!resp.ok) return { connected: false, engine: null, opencvVersion: null };
    const json = (await resp.json()) as Record<string, unknown>;
    const isVisionService =
      json.engine === 'python-opencv-fastapi' ||
      (typeof json.opencv_version === 'string' && json.opencv_version.trim().length > 0) ||
      typeof json.models_loaded === 'boolean';
    if (!isVisionService) {
      return { connected: false, engine: null, opencvVersion: null };
    }
    return {
      connected: true,
      engine: typeof json.engine === 'string' ? json.engine : 'python-fastapi',
      opencvVersion: typeof json.opencv_version === 'string' ? json.opencv_version : null,
    };
  } catch {
    return { connected: false, engine: null, opencvVersion: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function startPythonEngineIfAvailable(): Promise<void> {
  if (autoSpawnAttempted) return;
  autoSpawnAttempted = true;

  if (process.env.DISABLE_PYTHON_AUTOSPAWN === 'true') {
    autoSpawnNote = 'ปิดการรัน Python อัตโนมัติ (DISABLE_PYTHON_AUTOSPAWN=true) — ใช้ Built-in OpenCV WASM';
    return;
  }

  const alreadyUp = await probePythonHealth();
  if (alreadyUp.connected) {
    autoSpawnNote = `เชื่อมต่อ Python OpenCV FastAPI ที่รันอยู่แล้ว (OpenCV ${alreadyUp.opencvVersion || '4.x'})`;
    return;
  }

  const pythonBin = findPythonExecutable();
  if (!pythonBin || !checkPythonDepsReady(pythonBin)) {
    autoSpawnNote = 'เครื่องยังไม่มี Python cv2/fastapi — ทำงานผ่าน Built-in OpenCV WASM อัตโนมัติ';
    return;
  }

  const engineDir = path.resolve(process.cwd(), 'python_ai_engine');
  try {
    pythonProc = spawn(pythonBin, ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8000'], {
      cwd: engineDir,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    pythonProc.on('exit', () => {
      pythonProc = null;
    });

    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const check = await probePythonHealth();
      if (check.connected) {
        autoSpawnNote = `เปิด Python OpenCV FastAPI อัตโนมัติสำเร็จ (OpenCV ${check.opencvVersion || '4.x'})`;
        return;
      }
    }
    autoSpawnNote = 'เริ่มต้น Python FastAPI ไม่ทันเวลา — ใช้ Built-in OpenCV WASM สำรองอัตโนมัติ';
  } catch (err) {
    autoSpawnNote = `เปิด Python OpenCV ไม่สำเร็จ (${err instanceof Error ? err.message : 'error'}) — ใช้ Built-in OpenCV WASM`;
  }
}

export function stopPythonEngine(): void {
  if (pythonProc && !pythonProc.killed) {
    pythonProc.kill('SIGTERM');
    pythonProc = null;
  }
}

export function getPythonAutoSpawnStatus(): { attempted: boolean; note: string } {
  return { attempted: autoSpawnAttempted, note: autoSpawnNote };
}
