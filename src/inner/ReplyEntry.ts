import { createContext } from 'react';

import type { Status } from './api';

export const ReplyEntry = createContext<(status: Status) => void>(() => undefined);
