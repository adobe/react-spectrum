'use client';

import {ActionButton, Button, Text, ToastQueue, Tooltip, TooltipTrigger} from '@react-spectrum/s2';
import CheckmarkCircle from '@react-spectrum/s2/icons/CheckmarkCircle';
import ChevronDown from '@react-spectrum/s2/icons/ChevronDown';
import ChevronUp from '@react-spectrum/s2/icons/ChevronUp';
import Copy from '@react-spectrum/s2/icons/Copy';
import {flushSync} from 'react-dom';
import React, {useEffect, useRef, useState} from 'react';
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};

const container = style({
  backgroundColor: 'layer-1',
  marginY: 20,
  borderRadius: 'xl',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12
});

const body = style({
  font: {default: 'code-xs', lg: 'code-sm'},
  maxHeight: {
    default: '[4.5lh]',
    isExpanded: 800
  },
  overflow: {
    default: 'clip',
    isExpanded: 'auto'
  },
  position: 'relative',
  width: 'full'
});

const promptText = style({
  color: 'body',
  margin: 0,
  whiteSpace: 'pre-wrap'
});

const footer = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8
});

export interface CopyPromptProps {
  /** The prompt text to display and copy. */
  prompt: string;
}

export function CopyPrompt({prompt}: CopyPromptProps) {
  let [isCopied, setIsCopied] = useState(false);
  let [isExpanded, setExpanded] = useState(false);
  let timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeout.current) {
        clearTimeout(timeout.current);
      }
    };
  }, []);

  let handleCopy = () => {
    if (timeout.current) {
      clearTimeout(timeout.current);
    }
    navigator.clipboard
      .writeText(prompt)
      .then(() => {
        setIsCopied(true);
        timeout.current = setTimeout(() => setIsCopied(false), 2000);
      })
      .catch(() => {
        ToastQueue.negative('Failed to copy.');
      });
  };

  let expandLabel = isExpanded ? 'Collapse prompt' : 'Expand prompt';

  return (
    <div className={container} data-example-switcher>
      <div className={body({isExpanded})}>
        <div
          style={{
            maskImage: isExpanded ? undefined : 'linear-gradient(white 50%, transparent)',
            maxHeight: isExpanded ? undefined : 'inherit'
          }}>
          <p className={promptText}>{prompt}</p>
        </div>
      </div>
      <div className={footer}>
        <Button variant="accent" onPress={handleCopy}>
          {isCopied ? <CheckmarkCircle /> : <Copy />}
          <Text>{isCopied ? 'Copied' : 'Copy prompt'}</Text>
        </Button>
        <TooltipTrigger>
          <ActionButton
            isQuiet
            aria-label={expandLabel}
            onPress={() => {
              viewTransition(() => {
                setExpanded(!isExpanded);
              });
            }}>
            {isExpanded ? <ChevronUp /> : <ChevronDown />}
          </ActionButton>
          <Tooltip>{expandLabel}</Tooltip>
        </TooltipTrigger>
      </div>
    </div>
  );
}

function viewTransition(cb: () => void) {
  if ('startViewTransition' in document) {
    // @ts-ignore
    document.startViewTransition(() => flushSync(() => cb()));
  } else {
    cb();
  }
}

export default CopyPrompt;
