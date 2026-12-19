/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */
'use client';
import React, {useEffect, useRef, useState} from 'react';
import {Button} from 'react-aria-components/Button';
import {Check, Copy} from 'lucide-react';

export function CopyCommand({command}: {command: string}) {
  let [copied, setCopied] = useState(false);
  let timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  let copy = () => {
    navigator.clipboard?.writeText(command);
    setCopied(true);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mt-4 flex items-center justify-between gap-2 rounded-lg bg-zinc-100 dark:bg-zinc-900/90 border border-black/8 dark:border-white/10 px-3 py-2">
      <code className="text-xs font-mono text-zinc-800 dark:text-zinc-200 overflow-x-auto no-scrollbar whitespace-nowrap">
        {command}
      </code>
      <Button
        aria-label={copied ? 'Copied command' : `Copy ${command}`}
        onPress={copy}
        className="shrink-0 inline-flex items-center justify-center rounded-md p-1.5 border-0 bg-transparent text-zinc-600 dark:text-zinc-400 hover:bg-black/8 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white pressed:scale-95 transition cursor-default focus-ring">
        {copied ? (
          <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
        ) : (
          <Copy className="w-4 h-4" />
        )}
      </Button>
    </div>
  );
}
