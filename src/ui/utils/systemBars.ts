import { registerPlugin } from '@capacitor/core';
import { isNativeAndroid } from './platform';

export interface SystemBarsPlugin {
  setBars(options: { color: string; darkIcons: boolean }): Promise<void>;
  saveFile(options: {
    filename: string;
    mimeType: string;
    content: string;
  }): Promise<{ saved: boolean; cancelled: boolean }>;
  openFile(options: {
    mimeType?: string;
  }): Promise<{ cancelled: boolean; content?: string }>;
}

const SystemBars = registerPlugin<SystemBarsPlugin>('SystemBars');

export function applyNativeSystemBars(color: string, darkIcons: boolean): void {
  if (!isNativeAndroid()) return;
  void SystemBars.setBars({ color, darkIcons }).catch(() => {});
}

export async function saveFileWithPicker(
  filename: string,
  content: string,
  mimeType: string
): Promise<'saved' | 'cancelled' | 'unsupported'> {
  if (!isNativeAndroid()) return 'unsupported';
  const res = await SystemBars.saveFile({ filename, mimeType, content });
  return res.saved ? 'saved' : 'cancelled';
}

export async function openFileWithPicker(
  mimeType = 'application/json'
): Promise<{ status: 'picked'; content: string } | { status: 'cancelled' } | { status: 'unsupported' }> {
  if (!isNativeAndroid()) return { status: 'unsupported' };
  const res = await SystemBars.openFile({ mimeType });
  if (res.cancelled || typeof res.content !== 'string') return { status: 'cancelled' };
  return { status: 'picked', content: res.content };
}
