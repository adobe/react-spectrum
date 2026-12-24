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

import {ActionButton, ActionButtonContext} from '@react-spectrum/s2/ActionButton';
import Attach from '@react-spectrum/s2/icons/Attach';
import {Attachment, AttachmentList, AttachmentListProps, AttachmentPreview} from './AttachmentList';
import {Autocomplete} from 'react-aria-components/Autocomplete';
import {Button, ButtonContext} from '@react-spectrum/s2/Button';
import {Cell} from './loader/data';
import {CenterBaseline} from '@react-spectrum/s2/CenterBaseline';
import {color, css, space, style, StyleString} from '@react-spectrum/s2/style' with {type: 'macro'};
import {
  createContext,
  createRef,
  forwardRef,
  use,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {FocusableRef, FocusableRefValue} from '@react-types/shared';
import {getActiveElement} from 'react-aria/private/utils/shadowdom/DOMFunctions';
import {getInteractionModality} from 'react-aria/private/interactions/useFocusVisible';
import {getOwnerDocument} from 'react-aria/private/utils/domHelpers';
import {IconContext, MenuTriggerProps} from '@react-spectrum/s2';
import {InternalChatContext, PromptFocusContext} from './Chat';
// @ts-ignore
import intlMessages from '../intl/*.json';
import {isFileDropItem, useDrop} from 'react-aria-components/useDrop';
import {Link} from '@react-spectrum/s2/Link';
import {LinkButtonContext} from '@react-spectrum/s2/LinkButton';
import {matchMimeType} from './mimeType';
import {Menu, MenuItem, MenuItemProps, MenuTrigger} from '@react-spectrum/s2/Menu';
import {mergeStyles} from '@react-spectrum/s2/mergeStyles';
import Microphone from '@react-spectrum/s2/icons/Microphone';
import {PixelLoader} from './loader/react';
import Plus from '@react-spectrum/s2/icons/Add';
import {Popover, PopoverProps} from '@react-spectrum/s2/Popover';
import {
  Position,
  SelectedRange,
  TokenFieldSegment,
  TokenFieldValue,
  TokenSegment
} from 'react-stately/useTokenFieldState';
import {PromptFieldContainer} from './PromptFieldContainer';
import {Provider} from 'react-aria-components/slots';
import {scrollFade} from './style/style-macro' with {type: 'macro'};
import Send from '@react-spectrum/s2/icons/ArrowUpSend';
import {setTokenFieldSelection} from 'react-aria/useTokenField';
import {
  SpeechRecognizer,
  SpeechRecognizerOptions,
  useVoiceInput,
  VoiceInputErrorCode
} from './useVoiceInput';
import Stop from '@react-spectrum/s2/icons/StopProcessing';
import {Text} from '@react-spectrum/s2/Card';
import {ToggleButton, ToggleButtonContext} from '@react-spectrum/s2/ToggleButton';
import {
  Token,
  TokenField,
  tokenFieldPositionToDOMRange,
  TokenInput,
  TokenProps
} from 'react-aria-components/TokenField';
import {Tooltip, TooltipTrigger} from '@react-spectrum/s2/Tooltip';
import {useControlledState} from 'react-stately/useControlledState';
import {useEffectEvent} from 'react-aria/private/utils/useEffectEvent';
import {useEvent} from 'react-aria/private/utils/useEvent';
import {useFocusableRef} from './useDOMRef';
import {useFocusWithin} from 'react-aria/useFocusWithin';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useLayoutEffect} from 'react-aria/private/utils/useLayoutEffect';
import {useLocale} from 'react-aria/I18nProvider';
import {
  useLocalizedStringDictionary,
  useLocalizedStringFormatter
} from 'react-aria/useLocalizedStringFormatter';

export interface PromptFieldAttachment {
  id: string;
  file: File;
  image: string;
}

export interface PromptFieldProps {
  children: React.ReactNode;
  acceptedAttachmentTypes?: string[];
  value?: PromptFieldValue;
  defaultValue?: PromptFieldValue;
  onChange?: (value: PromptFieldValue) => void;
  attachments?: PromptFieldAttachment[];
  defaultAttachments?: PromptFieldAttachment[];
  onAttachmentsChange?: (attachments: PromptFieldAttachment[]) => void;
  onSubmit?: (prompt: PromptFieldValue, attachments: PromptFieldAttachment[]) => void;
  isGenerating?: boolean;
  onStop?: () => void;
  onAddAttachments?: (attachments: PromptFieldAttachment[]) => void;
  onRemoveAttachments?: (attachments: PromptFieldAttachment[]) => void;
  onAITermsPress?: () => void;
  styles?: StyleString;
  /** @default 'balanced' */
  variant?: 'balanced' | 'prominent' | 'subtle';
  brandColor?: string;
  /**
   * The size of the PromptField.
   *
   * @default 'M'
   */
  size?: 'S' | 'M';
  /**
   * Custom text for the AI usage disclaimer shown below the prompt field.
   */
  aiDisclaimer?: React.ReactNode;
}

interface PromptFieldState {
  attachments: PromptFieldAttachment[];
  setAttachments: React.Dispatch<React.SetStateAction<PromptFieldAttachment[]>>;
  acceptedAttachmentTypes?: string[];
  prompt: PromptFieldValue;
  setPrompt: React.Dispatch<React.SetStateAction<PromptFieldValue>>;
  inputRef: React.RefObject<HTMLDivElement | null>;
  onSubmit?: () => void;
  onStop?: () => void;
  isGenerating: boolean;
  onAddAttachments?: (attachments: PromptFieldAttachment[]) => void;
  onRemoveAttachments?: (attachments: PromptFieldAttachment[]) => void;
  isListening: boolean;
  setListening: React.Dispatch<React.SetStateAction<boolean>>;
  // Set by PromptFieldVoiceButton; lets submit stop dictation and suppress the post-stop
  // re-commit of the transcript so the submitted (and cleared) prompt is not repopulated.
  voiceStopRef: React.RefObject<(() => void) | null>;
}

// TODO: make this customizable
const tokenRegex = /(?<=\s|^)(https?:\/\/)?(www\.)?([^/\s]+\.[a-z]{2,}(\/\S+)?)(?=\s)/g;
function tokenizeURLs(text: string): TokenFieldSegment[] {
  if (text.length === 0) {
    return [{type: 'text', text}];
  }

  tokenRegex.lastIndex = 0;

  let match: RegExpExecArray | null = null;
  let start = 0;
  let segments: TokenFieldSegment[] = [];
  while ((match = tokenRegex.exec(text))) {
    if (match.index > start) {
      segments.push({type: 'text', text: text.slice(start, match.index)});
    }
    segments.push({type: 'token', text: match[3], value: {type: 'url', url: match[0]}});
    start = match.index + match[0].length;
  }

  if (start < text.length) {
    segments.push({type: 'text', text: text.slice(start)});
  }

  return segments;
}

interface UrlTokenValue {
  type: 'url';
  url: string;
}

interface PlaceholderTokenValue {
  type: 'placeholder';
  placeholderType: 'token';
  /** Anchor character to insert when the user starts typing (e.g. '@'). */
  anchor: string;
  /** Expected value type to filter completions by. */
  valueType: string | null;
}

interface PlaceholderTextTokenValue {
  type: 'placeholder';
  placeholderType: 'text';
}

interface AnchorTokenValue {
  type: 'anchor';
  valueType: string;
}

interface CustomTokenValue {
  type: 'custom';
  /** Anchor character to insert when the user starts typing to replace the token (e.g. '@'). */
  anchor: string;
  /** Type of the token value, used to filter replacement completions. */
  valueType: string;
  /** Arbitrary token data. */
  data: any;
}

export type PromptFieldTokenValue =
  | UrlTokenValue
  | PlaceholderTokenValue
  | PlaceholderTextTokenValue
  | AnchorTokenValue
  | CustomTokenValue;

export class PromptFieldValue extends TokenFieldValue<PromptFieldTokenValue> {
  tokenize(text: string): TokenFieldSegment[] {
    return tokenizeURLs(text);
  }

  replaceRangeWithSegments(
    start: Position,
    end: Position,
    segments: TokenFieldSegment[],
    coalesce = true
  ): this {
    let slice = this.slice(start, end).segments;
    let token = slice[0];
    if (
      slice.length === 1 &&
      token.type === 'token' &&
      ((token.value?.type === 'placeholder' && token.value.placeholderType === 'token') ||
        token.value?.type === 'custom') &&
      segments.length === 1 &&
      segments[0].type === 'text' &&
      !segments[0].text.startsWith(token.value.anchor)
    ) {
      segments = [
        {
          type: 'token',
          text: token.value.anchor,
          value: {type: 'anchor', valueType: token.value.valueType}
        },
        ...segments
      ];
    }
    return super.replaceRangeWithSegments(start, end, segments, coalesce);
  }

  toString() {
    return this.segments
      .map(s => (s.type === 'token' && s.value?.type === 'url' ? s.value.url : s.text))
      .join('');
  }
}

const PromptFieldContext = createContext<PromptFieldState & {size: 'S' | 'M'}>({
  attachments: [],
  setAttachments: () => {},
  prompt: new PromptFieldValue([]),
  setPrompt: () => {},
  inputRef: createRef(),
  isGenerating: false,
  isListening: false,
  setListening: () => {},
  voiceStopRef: createRef(),
  size: 'M'
});

// to communicate the anchor position to the menu items in the completion popover
// need this so we can replace the inline filter text rather than inserting it at the current caret
// aka the difference between a slash command and using the + menu which won't have filter text
const PromptCompletionAnchorContext = createContext<Position | null>(null);

/**
 * A PromptField allows users to compose and submit prompts containing text, tokens, and
 * attachments.
 */
export const PromptField = forwardRef(function PromptField(
  props: PromptFieldProps,
  ref: FocusableRef<HTMLDivElement>
) {
  let {
    children,
    acceptedAttachmentTypes,
    isGenerating = false,
    onStop,
    styles,
    onAddAttachments,
    onRemoveAttachments,
    variant = 'balanced',
    brandColor,
    size = 'M'
  } = props;
  // Not using RAC DropZone because it adds its own focusable button,
  // and we want to avoid an extra tab. We support pasting files directly into the input.
  let inputRef = useRef<HTMLDivElement>(null);
  let voiceStopRef = useRef<(() => void) | null>(null);
  let domRef = useFocusableRef(ref, inputRef);
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-spectrum/ai');
  let [prompt, setPrompt] = useControlledState(
    props.value,
    props.defaultValue ?? new PromptFieldValue([]),
    props.onChange
  );
  let [attachments, setAttachments] = useControlledState(
    props.attachments,
    props.defaultAttachments ?? [],
    props.onAttachmentsChange
  );
  let {dropProps, isDropTarget} = useDrop({
    ref: inputRef,
    hasDropButton: true,
    isDisabled: !acceptedAttachmentTypes,
    getDropOperation(types) {
      return acceptedAttachmentTypes && types.has(acceptedAttachmentTypes) ? 'copy' : 'cancel';
    },
    async onDrop(e) {
      let files = await Promise.all(
        e.items
          .filter(isFileDropItem)
          .filter(item => matchMimeType(item.type, acceptedAttachmentTypes!))
          .map(async item => ({
            id: crypto.randomUUID(),
            file: await item.getFile(),
            image: item.type.startsWith('image/') ? URL.createObjectURL(await item.getFile()) : ''
          }))
      );
      onAddAttachments?.(files);
      setAttachments(attachments => [...attachments, ...files]);
    }
  });

  let [isListening, setListening] = useState(false);
  let {onFocusChange} = useContext(PromptFocusContext);
  let {focusWithinProps} = useFocusWithin({onFocusWithinChange: onFocusChange});
  let {setPromptFieldSize} = useContext(InternalChatContext);
  useLayoutEffect(() => {
    setPromptFieldSize(size);
  }, [setPromptFieldSize, size]);

  let isPromptControlled = props.value !== undefined;
  let isAttachmentsControlled = props.attachments !== undefined;
  let onSubmit = () => {
    if (prompt.segments.length === 0 && attachments.length === 0) {
      return;
    }

    props.onSubmit?.(prompt, attachments);
    voiceStopRef.current?.();
    if (!isPromptControlled) {
      setPrompt(new PromptFieldValue([]));
    }
    if (!isAttachmentsControlled) {
      setAttachments([]);
    }
    inputRef.current?.focus();
  };

  return (
    <PromptFieldContext.Provider
      value={{
        attachments,
        setAttachments,
        acceptedAttachmentTypes,
        prompt,
        setPrompt,
        inputRef,
        onSubmit,
        isGenerating,
        isListening,
        setListening,
        voiceStopRef,
        onStop,
        onAddAttachments,
        onRemoveAttachments,
        size
      }}>
      <Provider
        values={[
          [ButtonContext, {staticColor: 'auto', size}],
          [LinkButtonContext, {staticColor: 'auto', size}],
          [ActionButtonContext, {staticColor: 'auto', size}],
          [ToggleButtonContext, {staticColor: 'auto', size}]
        ]}>
        <div
          ref={domRef}
          {...focusWithinProps}
          className={mergeStyles(style({display: 'flex', flexDirection: 'column'}), styles)}>
          <PromptFieldContainer
            {...dropProps}
            role="group"
            size={size}
            variant={variant}
            brandColor={brandColor}
            isGenerating={isGenerating ?? false}
            isDropTarget={isDropTarget}
            inputRef={inputRef}>
            {children}
          </PromptFieldContainer>
          <p className={style({font: 'ui-sm', color: 'gray-600', textAlign: 'center'})}>
            {props.aiDisclaimer ?? (
              <>
                {stringFormatter.format('promptfield.aiDisclaimer')}{' '}
                <Link
                  variant="secondary"
                  href={
                    'https://www.adobe.com/legal/licenses-terms/adobe-gen-ai-user-guidelines.html'
                  }
                  target="_blank"
                  onPress={props.onAITermsPress}>
                  {stringFormatter.format('promptfield.aiUserGuidlines')}
                </Link>
              </>
            )}
          </p>
        </div>
      </Provider>
    </PromptFieldContext.Provider>
  );
});

export interface PromptFieldAttachmentListProps extends AttachmentListProps<PromptFieldAttachment> {
  children?: (attachment: PromptFieldAttachment) => React.ReactNode;
}

/**
 * PromptFieldAttachmentList displays a list of file attachments within a PromptField.
 */
export function PromptFieldAttachmentList(props: PromptFieldAttachmentListProps) {
  let {children} = props;
  let {attachments, setAttachments, onRemoveAttachments, inputRef} = useContext(PromptFieldContext);
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-spectrum/ai');
  if (attachments.length === 0) {
    return null;
  }

  return (
    <AttachmentList
      {...props}
      aria-label={stringFormatter.format('promptfield.attachments')}
      onRemove={keys => {
        let removedAttachments = attachments.filter(attachment => keys.has(attachment.id));
        onRemoveAttachments?.(removedAttachments);
        setAttachments(attachments => attachments.filter(attachment => !keys.has(attachment.id)));
        if (removedAttachments.length === attachments.length) {
          inputRef.current?.focus();
        }
      }}
      items={attachments}>
      {children ||
        (attachment => (
          <Attachment>
            <AttachmentPreview mimeType={attachment.file.type} src={attachment.image} />
          </Attachment>
        ))}
    </AttachmentList>
  );
}

export interface PromptTokenFieldProps {
  completionTrigger?: RegExp;
  renderCompletions?: (
    filterValue: string,
    valueType: string | null
  ) => React.ReactNode[] | null | Promise<React.ReactNode[] | null>;
  children?: (segment: TokenSegment<PromptFieldTokenValue>) => React.ReactElement;
  pixelLoader?: Cell[] | Cell[][];
  shouldAnimatePixelLoader?: boolean;
  placeholder?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onKeyUp?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  // TODO: temp api for coworker so that the weird popover shrinking behavior
  // doesn't appear when rendering near edge of page
  menuWidth?: number;
}

/**
 * PromptTokenField renders an editable text input for a prompt, and supports inserting inline
 * object references as tokens via autocomplete.
 */
export function PromptTokenField(props: PromptTokenFieldProps) {
  let {
    completionTrigger,
    renderCompletions,
    children,
    pixelLoader,
    shouldAnimatePixelLoader = false,
    placeholder,
    menuWidth,
    onKeyDown: onKeyDownProp,
    onKeyUp: onKeyUpProp
  } = props;
  let {
    prompt,
    setPrompt,
    acceptedAttachmentTypes,
    setAttachments,
    onAddAttachments,
    inputRef,
    onSubmit,
    isGenerating,
    isListening,
    size
  } = useContext(PromptFieldContext);
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-spectrum/ai');
  let [isFocused, setFocused] = useState(false);

  let [filterAnchor, filterValue, filterType] = useMemo(() => {
    // If on a placeholder token, show suggestions.
    let slice = prompt.slice(prompt.selectedRange.start, prompt.selectedRange.end);
    let segment = slice.segments.length === 1 ? slice.segments[0] : null;
    if (
      segment?.type === 'token' &&
      ((segment.value?.type === 'placeholder' && segment.value.placeholderType === 'token') ||
        segment.value?.type === 'custom')
    ) {
      return [prompt.selectedRange.start, segment.value.anchor, segment.value.valueType ?? null];
    }

    if (completionTrigger) {
      // Find a preceding anchor token. This tells us what kind of object to filter for.
      let anchorTokenIndex = -1;
      let filterType: string | null = null;
      for (
        let index = Math.min(prompt.selectedRange.anchor.index, prompt.segments.length - 1);
        index >= 0;
        index--
      ) {
        let segment = prompt.segments[index];
        if (segment.type === 'token' && segment.value?.type === 'anchor') {
          anchorTokenIndex = index;
          filterType = segment.value?.valueType;
          break;
        }
      }

      let filterAnchor = prompt.findText(
        prompt.caretPosition,
        TokenFieldValue.Direction.Backward,
        completionTrigger
      );

      // If anchor token is after text anchor, use it.
      if (anchorTokenIndex >= 0 && (!filterAnchor || anchorTokenIndex > filterAnchor.index)) {
        filterAnchor = {index: anchorTokenIndex, offset: 0};
      }

      // Filter text is the text between the anchor and the caret position.
      if (filterAnchor != null) {
        let filterValue = prompt.slice(filterAnchor, prompt.caretPosition).toString();
        return [filterAnchor, filterValue, filterType];
      }
    }
    return [null, null, null];
  }, [completionTrigger, prompt]);

  let items = useMemo(() => {
    return filterValue != null ? renderCompletions?.(filterValue, filterType) : null;
  }, [filterValue, filterType, renderCompletions]);

  let tab = (dir: number) => {
    let nextPrompt = selectNextToken(prompt, dir);
    if (nextPrompt) {
      setPrompt(nextPrompt);
      return true;
    }
    return false;
  };

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      Tab: () => tab(1),
      'Shift+Tab': () => tab(-1)
    }
  });

  return (
    <div
      className={style({
        display: 'flex',
        gap: {
          size: {
            M: 12,
            S: 8
          }
        },
        alignItems: 'baseline',
        color: {
          default: 'transparent-overlay-600',
          isFocused: 'body',
          forcedColors: 'ButtonText'
        },
        transition: 'default',
        transitionDuration: 700,
        transitionTimingFunction: '[cubic-bezier(0.32, 0.72, 0, 1)]',
        paddingStart: {
          size: {
            M: space(5),
            S: 2
          }
        },
        flexGrow: 1,
        flexShrink: 1,
        marginY: -16,
        marginEnd: -16,
        '--loader-color': {
          type: 'color',
          value: {
            default: 'gray-1000',
            isFocused: 'body',
            forcedColors: 'ButtonText'
          }
        },
        '--loader-opacity': {
          type: 'opacity',
          value: {
            default: 0.64,
            isFocused: 1,
            forcedColors: 1
          }
        }
      })({size, isFocused: isFocused || prompt.segments.length > 0})}>
      <CenterBaseline>
        <PixelLoader
          size={21}
          isPlaying={isGenerating && shouldAnimatePixelLoader}
          icon={pixelLoader}
          color="var(--loader-color)"
          className={style({
            opacity: '--loader-opacity',
            transition: 'opacity',
            transitionDuration: 700,
            transitionTimingFunction: '[cubic-bezier(0.32, 0.72, 0, 1)]'
          })}
        />
      </CenterBaseline>
      <Autocomplete>
        <div
          role="presentation"
          onKeyDown={onKeyDownProp}
          onKeyUp={onKeyUpProp}
          className={style({flexGrow: 1, minWidth: 0})}>
          <TokenField
            value={prompt}
            onChange={setPrompt}
            allowsNewlines
            aria-label={stringFormatter.format('promptfield.label')}
            isReadOnly={isListening}
            onSubmit={onSubmit}
            onKeyDown={keyboardProps.onKeyDown}
            onFocus={e => {
              if (e.isTrusted) {
                setFocused(true);

                // If shift tabbing into the prompt field, select the last placeholder if any.
                if (
                  e.relatedTarget &&
                  getInteractionModality() === 'keyboard' &&
                  e.currentTarget.compareDocumentPosition(e.relatedTarget) &
                    Node.DOCUMENT_POSITION_FOLLOWING
                ) {
                  let lastPlaceholder = prompt.segments.findLastIndex(s => s.type === 'token');
                  if (lastPlaceholder >= 0) {
                    setPrompt(value =>
                      value.withSelectedRange(
                        new TokenFieldValue.SelectedRange(
                          {index: lastPlaceholder, offset: 0},
                          {index: lastPlaceholder, offset: 1}
                        )
                      )
                    );
                  }
                }
              }
            }}
            onBlur={e => {
              if (e.isTrusted) {
                setFocused(false);
              }
            }}
            onPaste={
              acceptedAttachmentTypes
                ? e => {
                    let clipboardData = e.clipboardData as DataTransfer;
                    let attachments: PromptFieldAttachment[] = [];
                    for (let item of clipboardData.items) {
                      if (
                        item.kind === 'file' &&
                        matchMimeType(item.type, acceptedAttachmentTypes)
                      ) {
                        let file = item.getAsFile()!;
                        attachments.push({
                          id: crypto.randomUUID(),
                          file,
                          image: file.type.startsWith('image/') ? URL.createObjectURL(file) : ''
                        });
                      }
                    }
                    if (attachments.length > 0) {
                      onAddAttachments?.(attachments);
                      setAttachments(prev => [...prev, ...attachments]);
                    }
                  }
                : undefined
            }>
            <TokenInput
              data-placeholder={
                placeholder ||
                stringFormatter.format(
                  size === 'S' ? 'promptfield.placeholder.small' : 'promptfield.placeholder'
                )
              }
              ref={inputRef}
              className={
                css('&:empty::before { content: attr(data-placeholder); }') +
                ' ' +
                scrollFade({y: 16}) +
                style<{size: 'S' | 'M'; isFocused: boolean}>({
                  font: {
                    default: 'ui-lg',
                    size: {
                      M: 'ui-lg',
                      S: 'ui'
                    }
                  },
                  color: {
                    default: 'neutral',
                    ':empty': {
                      default: 'transparent-overlay-1000/56',
                      isFocused: 'transparent-overlay-1000/80',
                      forcedColors: 'GrayText'
                    }
                  },
                  width: 'full',
                  height: 'full',
                  minHeight: 'calc(1lh + 32px)',
                  maxHeight: '30cqh',
                  overflow: 'auto',
                  paddingY: 16,
                  paddingEnd: 16,
                  scrollPaddingY: 16,
                  boxSizing: 'border-box',
                  outlineStyle: 'none',
                  cursor: 'text',
                  transition: 'colors',
                  transitionDuration: 700,
                  transitionTimingFunction: '[cubic-bezier(0.32, 0.72, 0, 1)]'
                })({size, isFocused})
              }>
              {useCallback(
                (token: TokenSegment<PromptFieldTokenValue>) => {
                  if (token.value?.type === 'anchor') {
                    return <Token>{token.text}</Token>;
                  } else {
                    return children ? (
                      children(token)
                    ) : (
                      <PromptToken token={token}>{token.text}</PromptToken>
                    );
                  }
                },
                [children]
              )}
            </TokenInput>
          </TokenField>
        </div>
        <PromptTokenFieldPopover
          filterAnchor={filterAnchor}
          items={useDeferredValue(items)}
          isFocused={isFocused}
          menuWidth={menuWidth}
        />
      </Autocomplete>
    </div>
  );
}

function selectNextToken(
  prompt: PromptFieldValue,
  dir: number,
  placeholder = false
): PromptFieldValue | null {
  let index = prompt.caretPosition.index;
  for (let i = index + dir; i >= 0 && i < prompt.segments.length; i += dir) {
    let segment = prompt.segments[i];
    if (segment.type === 'token' && (!placeholder || segment.value?.type === 'placeholder')) {
      return prompt.withSelectedRange(
        new TokenFieldValue.SelectedRange(
          {index: i, offset: 0},
          {index: i, offset: segment.text.length}
        )
      );
    }
  }

  return null;
}

export interface PromptTokenFieldPopoverProps extends Omit<PopoverProps, 'shouldSkipAnimation'> {
  filterAnchor?: Position | null;
  items?: React.ReactNode[] | null | Promise<React.ReactNode[] | null>;
  isFocused?: boolean;
  // TODO: temp for coworker see above comment
  menuWidth?: number;
}

function PromptTokenFieldPopover(props: PromptTokenFieldPopoverProps) {
  let {filterAnchor, items, isFocused, menuWidth} = props;
  let {inputRef, prompt} = useContext(PromptFieldContext);

  let resolvedItems = items instanceof Promise ? use(items) : items;

  let key = 'popover';
  if (filterAnchor) {
    // If on a token, anchor to the end of the previous text segment.
    if (filterAnchor.index > 0 && filterAnchor.offset === 0) {
      filterAnchor = {
        index: filterAnchor.index - 1,
        offset: prompt.segments[filterAnchor.index - 1].text.length
      };
    }
    // Reposition the popover when the anchor changes.
    key = `${filterAnchor.index}:${filterAnchor.offset}`;
  }

  // Keep completions closed across caret and focus changes until the prompt text changes.
  let [lastClosedWith, setLastClosedWith] = useState<{
    segments: typeof prompt.segments;
  } | null>(null);
  let isClosed = lastClosedWith != null && lastClosedWith.segments === prompt.segments;
  if (lastClosedWith != null && lastClosedWith.segments !== prompt.segments) {
    setLastClosedWith(null);
  }

  let isOpen =
    !isClosed &&
    isFocused &&
    filterAnchor != null &&
    resolvedItems != null &&
    resolvedItems.length > 0;

  // Blur hides the controlled popover without calling onOpenChange.
  useEvent(inputRef, 'blur', e => {
    if (e.isTrusted && isOpen) {
      setLastClosedWith({segments: prompt.segments});
    }
  });

  // Cache items so that popover content doesn't flicker to empty while animating out
  let [menuItems, setMenuItems] = useState(resolvedItems);
  if (resolvedItems !== menuItems && resolvedItems != null && resolvedItems.length > 0) {
    setMenuItems(resolvedItems);
  }

  return (
    <Popover
      triggerRef={inputRef}
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) {
          setLastClosedWith({segments: prompt.segments});
        }
      }}
      isNonModal
      hideArrow
      placement="bottom start"
      // since this is now virtualized we need a fallback width and padding is controlled by virtualizeer
      padding="none"
      UNSAFE_style={{width: menuWidth ?? 150}}
      key={key}
      getTargetRect={target => {
        return tokenFieldPositionToDOMRange(target, filterAnchor!).getBoundingClientRect();
      }}>
      <PromptCompletionAnchorContext.Provider value={props.filterAnchor ?? null}>
        <Menu isVirtualized>{menuItems}</Menu>
      </PromptCompletionAnchorContext.Provider>
    </Popover>
  );
}

export interface PromptTokenProps extends Omit<
  TokenProps,
  'children' | 'render' | 'className' | 'style'
> {
  token: TokenSegment<PromptFieldTokenValue>;
  children: React.ReactNode;
}

/**
 * A PromptToken displays a non-editable inline object reference within a PromptTokenField.
 */
export function PromptToken(props: PromptTokenProps) {
  let {size} = useContext(PromptFieldContext)!;
  return (
    <Token
      {...props}
      className={renderProps =>
        style({
          font: {
            size: {
              M: 'ui',
              S: 'ui-sm'
            }
          },
          backgroundColor: {
            default: 'transparent-overlay-1000/10',
            isSelected: 'blue-800'
          },
          color: {
            default: 'body',
            isSelected: 'white'
          },
          outlineStyle: {
            default: 'solid',
            isPlaceholder: 'dashed'
          },
          outlineWidth: 1,
          outlineColor: {
            default: 'transparent-overlay-1000/10',
            isPlaceholder: 'transparent-overlay-1000/40'
          },
          outlineOffset: -1,
          borderRadius: 'pill',
          boxShadow: `[inset 0 24px 32px 0 ${color('transparent-white-50')}, 0 8px 32px 0 ${color('transparent-black-50')}]`,
          boxDecorationBreak: 'clone',
          paddingX: 8,
          // not using inline-flex here due to a text selection bug in WebKit.
          paddingY: {
            size: {
              M: space(3),
              S: 2
            }
          },
          lineHeight: '[1em]',
          cursor: 'default',
          '--iconPrimary': {
            type: 'fill',
            value: 'currentColor'
          }
        })({...renderProps, isPlaceholder: props.token.value?.type === 'placeholder', size})
      }>
      <IconContext.Provider
        value={{
          styles: style({
            size: '1lh',
            display: 'inline-block',
            verticalAlign: '[-0.18em]',
            marginEnd: 4
          })
        }}>
        {props.children}
      </IconContext.Provider>
    </Token>
  );
}

export interface PromptFieldToolbarProps {
  children: React.ReactNode;
}

/**
 * PromptFieldToolbar contains action buttons related to the PromptField.
 */
export function PromptFieldToolbar(props: PromptFieldToolbarProps) {
  let {children} = props;
  return (
    <div
      className={style({
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 16
      })}>
      {children}
    </div>
  );
}

export interface PromptFieldSubmitButtonProps {}

/** PromptFieldSubmitButton submits the PromptField. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function PromptFieldSubmitButton(props: PromptFieldSubmitButtonProps) {
  let {prompt, attachments, isGenerating, onSubmit, onStop} = useContext(PromptFieldContext);
  let showSubmit = !isGenerating || prompt.segments.length > 0 || attachments.length > 0;
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-spectrum/ai');
  return (
    <Button
      variant="primary"
      staticColor="auto"
      styles={style({alignSelf: 'end'})}
      isDisabled={prompt.segments.length === 0 && attachments.length === 0 && showSubmit}
      aria-label={
        showSubmit
          ? stringFormatter.format('promptfield.submitButton')
          : stringFormatter.format('promptfield.stopButton')
      }
      onPress={showSubmit ? onSubmit : onStop}>
      {showSubmit ? <Send /> : <Stop />}
    </Button>
  );
}

interface VoiceDraft {
  value: PromptFieldValue;
  transcript: string;
}

export interface PromptFieldVoiceButtonProps {
  /** Creates a new speech recognizer for each recording. Defaults to the browser's Web Speech API. */
  createSpeechRecognizer?: (options: SpeechRecognizerOptions) => SpeechRecognizer;
  lang?: string;
  isDisabled?: boolean;
  onError?: (code: VoiceInputErrorCode) => void;
  onToggle?: (isListening: boolean) => void;
}

/**
 * PromptFieldVoiceButton triggers voice input for the PromptField.
 */
export function PromptFieldVoiceButton(props: PromptFieldVoiceButtonProps) {
  let {createSpeechRecognizer, lang: langProp, isDisabled, onError, onToggle} = props;
  let {locale} = useLocale();
  let lang = langProp ?? locale;
  let {prompt, setPrompt, inputRef, setListening, voiceStopRef} = useContext(PromptFieldContext);
  let dictionary = useLocalizedStringDictionary<string, string>(intlMessages, '@react-spectrum/ai');

  let buttonRef = useRef<FocusableRefValue<HTMLButtonElement>>(null);
  let voicePrompt = useRef<{
    base: PromptFieldValue;
    accepted: VoiceDraft | null;
    pending: VoiceDraft[];
    stopped: boolean;
  } | null>(null);
  let {isSupported, isAborting, state, toggle, stop} = useVoiceInput({
    createSpeechRecognizer,
    lang,
    onError,
    onSessionStart() {
      voicePrompt.current = {
        base: prompt,
        accepted: {value: prompt, transcript: ''},
        pending: [],
        stopped: false
      };
    },
    onListeningChange(listening) {
      setListening(listening);
      if (listening) {
        onToggle?.(true);
      }
    }
  });

  useLayoutEffect(() => {
    voiceStopRef.current = () => {
      // Suppress all further writes, but keep the pending stop notification.
      if (voicePrompt.current) {
        voicePrompt.current.accepted = null;
      }
      stop();
    };
    return () => {
      voiceStopRef.current = null;
      voicePrompt.current = null;
      setListening(false);
    };
  }, [voiceStopRef, stop, setListening]);

  // A controlled parent can accept the preceding preview after a newer result arrives.
  useLayoutEffect(() => {
    if (!state) {
      voicePrompt.current = null;
      return;
    }
    let recording = voicePrompt.current;
    if (!recording?.accepted) {
      return;
    }
    let {accepted, pending} = recording;
    if (prompt === accepted.value) {
      return;
    }
    let index = pending.findIndex(preview => hasSamePromptContent(prompt, preview.value));
    if (index >= 0) {
      recording.accepted = {value: prompt, transcript: pending[index].transcript};
      // Keep only the previews newer than the accepted one.
      pending.length = index;
    } else if (hasSamePromptContent(prompt, accepted.value)) {
      accepted.value = prompt;
    } else {
      recording.accepted = null;
      pending.length = 0;
      if (state.phase === 'starting') {
        stop();
      }
    }
  });

  let applyVoiceTranscript = useEffectEvent(() => {
    let recording = voicePrompt.current;
    if (!state || state.phase === 'starting' || !recording) {
      return;
    }
    let {base, accepted} = recording;
    let shouldWrite = accepted && state.transcript !== accepted.transcript;
    if (state.phase === 'listening') {
      if (!isDisabled && shouldWrite) {
        let value = buildVoicePrompt(base, state.transcript);
        recording.pending.unshift({value, transcript: state.transcript});
        if (recording.pending.length > 2) {
          recording.pending.pop();
        }
        setPrompt(value);
      }
      return;
    }

    // Hand focus back once, even if the final transcript arrives much later.
    let input = inputRef.current;
    if (!recording.stopped && accepted && input) {
      let doc = getOwnerDocument(input);
      let active = getActiveElement(doc);
      if (active === buttonRef.current?.UNSAFE_getDOMNode() || active === doc.body) {
        input.focus();
        setTokenFieldSelection(input, prompt.selectedRange);
      }
    }
    if (state.phase === 'ended') {
      voicePrompt.current = null;
      if (accepted) {
        setPrompt(value => {
          if (!hasSamePromptContent(value, accepted.value)) {
            return value;
          }
          // Focusing the input can select a token. Restore the accepted caret even
          // when the last result was already displayed.
          return shouldWrite ? buildVoicePrompt(base, state.transcript) : accepted.value;
        });
      }
    }
    if (!recording.stopped) {
      recording.stopped = true;
      onToggle?.(false);
    }
  });

  useEffect(() => {
    applyVoiceTranscript();
  }, [state]);

  useLayoutEffect(() => {
    if (isDisabled) {
      stop();
    }
  }, [isDisabled, stop]);

  let isVoiceListening = state?.phase === 'listening';
  if (!isSupported) {
    return null;
  }

  let strings = dictionary.getStringsForLocale(locale);
  let label = strings['voicebutton.startListening'];
  switch (state?.phase) {
    case 'starting':
      label = strings['voicebutton.cancelRecording'] ?? strings['voicebutton.stopListening'];
      break;
    case 'listening':
      label = strings['voicebutton.stopListening'];
      break;
    case 'stopping':
      label = strings['voicebutton.finishingTranscription'] ?? strings['responsestatus.processing'];
      break;
  }

  return (
    <TooltipTrigger>
      <ToggleButton
        ref={buttonRef}
        staticColor="auto"
        isQuiet
        isSelected={isVoiceListening}
        isDisabled={isDisabled || isAborting || state?.phase === 'stopping'}
        aria-label={label}
        onPress={toggle}>
        <Microphone />
      </ToggleButton>
      <Tooltip>{label}</Tooltip>
    </TooltipTrigger>
  );
}

// Selection changes don't edit the draft. Always insert at the original caret.
function hasSamePromptContent(a: PromptFieldValue, b: PromptFieldValue): boolean {
  if (a.segments === b.segments) {
    return true;
  }
  return (
    a.segments.length === b.segments.length &&
    a.segments.every((segment, i) => {
      let other = b.segments[i];
      if (segment.text !== other.text) {
        return false;
      }
      if (segment.type === 'text' || other.type === 'text') {
        return segment.type === other.type;
      }
      return hasSameTokenValue(segment.value, other.value);
    })
  );
}

function hasSameTokenValue(a?: PromptFieldTokenValue, b?: PromptFieldTokenValue): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  switch (a.type) {
    case 'url':
      return b.type === 'url' && a.url === b.url;
    case 'anchor':
      return b.type === 'anchor' && a.valueType === b.valueType;
    case 'placeholder':
      if (b.type !== 'placeholder') {
        return false;
      }
      if (a.placeholderType === 'text' || b.placeholderType === 'text') {
        return a.placeholderType === b.placeholderType;
      }
      return a.anchor === b.anchor && a.valueType === b.valueType;
    case 'custom':
      // Application data is opaque. A different object may represent a different token.
      return (
        b.type === 'custom' &&
        a.anchor === b.anchor &&
        a.valueType === b.valueType &&
        Object.is(a.data, b.data)
      );
  }
}

function buildVoicePrompt(base: PromptFieldValue, voiceText: string): PromptFieldValue {
  if (!voiceText) {
    return base;
  }
  return base.replaceRange(base.caretPosition, base.caretPosition, voiceText);
}

export interface InsertMenuItemProps extends Pick<MenuTriggerProps, 'onOpenChange'> {
  children: React.ReactNode;
}

/**
 * InsertMenuButton renders an ActionButton with a plus icon that opens a menu.
 */
export function InsertMenuButton(props: InsertMenuItemProps) {
  let {children, onOpenChange} = props;
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-spectrum/ai');
  return (
    <MenuTrigger onOpenChange={onOpenChange}>
      <ActionButton
        isQuiet
        staticColor="auto"
        aria-label={stringFormatter.format('promptfield.insertButton')}>
        <Plus />
      </ActionButton>
      <Menu>{children}</Menu>
    </MenuTrigger>
  );
}
export interface AttachFileMenuItemProps extends Omit<
  MenuItemProps,
  | 'children'
  | 'UNSAFE_className'
  | 'UNSAFE_style'
  | 'download'
  | 'href'
  | 'hrefLang'
  | 'ping'
  | 'referrerPolicy'
  | 'rel'
  | 'routerOptions'
  | 'target'
> {}

/**
 * AttachFileMenuItem triggers a system file dialog to attach files within an InsertMenuButton.
 */
export function AttachFileMenuItem(props: AttachFileMenuItemProps) {
  let {onAction, ...otherProps} = props;
  let {acceptedAttachmentTypes, setAttachments, onAddAttachments} = useContext(PromptFieldContext);
  return (
    <MenuItem
      {...otherProps}
      onAction={() => {
        onAction?.();
        let input = document.createElement('input');
        input.type = 'file';
        if (acceptedAttachmentTypes) {
          input.accept = acceptedAttachmentTypes.join(',');
        }
        input.multiple = true;
        input.onchange = e => {
          let files = (e.currentTarget as HTMLInputElement).files;
          if (files && acceptedAttachmentTypes) {
            let attachments = Array.from(files)
              .filter(file => matchMimeType(file.type, acceptedAttachmentTypes))
              .map(file => ({
                id: crypto.randomUUID(),
                file,
                image: file.type.startsWith('image/') ? URL.createObjectURL(file) : ''
              }));
            if (attachments.length > 0) {
              onAddAttachments?.(attachments);
              setAttachments(prev => [...prev, ...attachments]);
            }
          }
        };
        input.click();
      }}>
      <Attach />
      <Text>Attach a file</Text>
    </MenuItem>
  );
}

// either replace the filter text (aka token replace) or insert value at current caret position (aka plain text inject)
function useInsertPromptSegment(segments: TokenFieldSegment[]) {
  let {setPrompt, inputRef} = useContext(PromptFieldContext);
  let anchor = useContext(PromptCompletionAnchorContext);
  let pendingSelection = useRef<SelectedRange | null>(null);
  return () => {
    setPrompt(value => {
      // Add a space only if not already followed by one, but move the cursor past the space in any case.
      let insert: TokenFieldSegment[] = [...segments];
      let endPosition = value.selectedRange.end;
      if (insert.length) {
        let space = value.findText(endPosition, TokenFieldValue.Direction.Forward, ' ');
        let hasFollowingSpace = space && value.slice(endPosition, space).segments.length === 0;
        insert.push({type: 'text', text: ' '});
        if (hasFollowingSpace && space) {
          space.offset++;
          endPosition = space;
        }
      }
      let newValue = value.replaceRangeWithSegments(
        anchor ?? value.selectedRange.start,
        endPosition,
        insert,
        false // Don't coalesce in undo/redo history.
      );
      newValue = selectNextToken(newValue, 1, true) || newValue;
      pendingSelection.current = newValue.selectedRange;
      return newValue;
    });

    if (anchor == null) {
      // Wait for popover animation, then restore cursor to after the inserted content.
      setTimeout(() => {
        if (inputRef.current && pendingSelection.current) {
          let range = pendingSelection.current;
          pendingSelection.current = null;
          inputRef.current.focus();
          // we need to update the position manually since TokenField's update caret logic only happens if the field is focused
          // but this insert can happen from the + menu aka the field isn't focused until this gets called which is too late
          setTokenFieldSelection(inputRef.current, range);
          // the above focus and setCursor call can cause the internally tracked caret position to be reset incorrectly
          // seemingly due to TokenField's isProgrammaticSelectionChange being flipped to false by setCursor and thus reset to 0 by the .focus
          // fix this by resetting to proper position below
          // happens when injecting multiple tokens one after another via + menu
          setPrompt(value => value.withSelectedRange(range));
        }
      }, 400);
    }
  };
}

export interface InsertTokenMenuItemProps extends Omit<
  MenuItemProps,
  | 'UNSAFE_className'
  | 'UNSAFE_style'
  | 'download'
  | 'href'
  | 'hrefLang'
  | 'ping'
  | 'referrerPolicy'
  | 'rel'
  | 'routerOptions'
  | 'target'
  | 'value'
> {
  token: TokenSegment<PromptFieldTokenValue>;
}

/**
 * InsertTokenMenuItem inserts a token (i.e. object reference) into the PromptField within an
 * InsertMenuButton.
 */
export function InsertTokenMenuItem(props: InsertTokenMenuItemProps) {
  let insert = useInsertPromptSegment([props.token]);

  return (
    <MenuItem
      {...props}
      onAction={() => {
        insert();
        props.onAction?.();
      }}
    />
  );
}

export interface InsertTextMenuItemProps extends Omit<
  MenuItemProps,
  | 'UNSAFE_className'
  | 'UNSAFE_style'
  | 'download'
  | 'href'
  | 'hrefLang'
  | 'ping'
  | 'referrerPolicy'
  | 'rel'
  | 'routerOptions'
  | 'target'
  | 'value'
> {
  text: string;
}

/**
 * InsertTextMenuItem inserts plain text into the PromptField from within an InsertMenuButton.
 */
export function InsertTextMenuItem(props: InsertTextMenuItemProps) {
  let insert = useInsertPromptSegment([{type: 'text', text: props.text}]);

  return (
    <MenuItem
      {...props}
      onAction={() => {
        insert();
        props.onAction?.();
      }}
    />
  );
}

export interface CommandMenuItemProps extends Omit<
  MenuItemProps,
  | 'UNSAFE_className'
  | 'UNSAFE_style'
  | 'download'
  | 'href'
  | 'hrefLang'
  | 'ping'
  | 'referrerPolicy'
  | 'rel'
  | 'routerOptions'
  | 'target'
> {}
// specifically for menu items that only trigger a callback in the autocomplete menu
// since they dont end up inserting a token or text, we need to clear the partial text that the user used
// to filter the menu
/**
 * CommandMenuItem performs an immediate action from within an InsertMenuButton.
 */
export function CommandMenuItem(props: CommandMenuItemProps) {
  let insert = useInsertPromptSegment([]);
  return (
    <MenuItem
      {...props}
      onAction={() => {
        insert();
        props.onAction?.();
      }}
    />
  );
}
