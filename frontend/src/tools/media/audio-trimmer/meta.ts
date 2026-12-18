import { lazy } from 'react';
import { Scissors } from 'lucide-react';
import type { ToolDefinition } from '@/registry/types';

export const toolMeta: ToolDefinition = {
  id: 'audio-trimmer',
  slug: 'audio-trimmer',
  name: 'Audio Trimmer',
  shortDescription: 'Cut a section out of an MP3, WAV, OGG or M4A file with fades, and export WAV or MP3.',
  description:
    'Open an audio file, drag the start and end on the waveform, add a fade in and out, play the selection and export it as WAV or MP3. The file is decoded and encoded in your browser and never uploaded.',
  category: 'media',
  keywords: ['audio', 'trim', 'cut', 'crop', 'mp3', 'wav', 'ogg', 'm4a', 'fade', 'ringtone', 'waveform', 'clip'],
  icon: Scissors,
  executionMode: 'browser',
  component: lazy(() => import('./index')),
};
