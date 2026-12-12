import { launches } from './launches';
import { memes } from './memes';
import { narratives } from './narratives';
import { stocks } from './stocks';
import { correction } from './correction';
import { wallet } from './wallet';
import type { Topic } from './types';

export const TOPICS: Topic[] = [launches, memes, narratives, stocks, correction, wallet];
export const topicById = (id: string) => TOPICS.find((t) => t.id === id);
