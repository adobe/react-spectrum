'use client';
import {memo, type ForwardedRef, type ReactNode, useRef} from 'react';
import {useToken, useTokenField, type AriaTokenFieldProps} from 'react-aria/useTokenField';
import {
  TokenFieldValue,
  useTokenFieldState,
  type TokenSegment
} from 'react-stately/useTokenFieldState';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useObjectRef} from 'react-aria/useObjectRef';
import {mergeProps} from 'react-aria/mergeProps';
import {Provider} from 'react-aria-components/slots';
import {Label, LabelContext} from 'react-aria-components/Label';
import {Text, TextContext} from 'react-aria-components/Text';
import './Form.css';
import './TokenField.css';

export {TokenFieldValue};

const CompositionRenderBlocker = memo(
  ({children}: {children: ReactNode; isComposing: boolean}) => children,
  (prev, next) => (next.isComposing ? true : prev.children === next.children)
);

export interface TokenProps {
  children: ReactNode;
}

export function Token({children}: TokenProps) {
  let ref = useRef<HTMLSpanElement>(null);
  let {tokenProps, isSelected} = useToken({}, {}, ref);

  return (
    <span
      {...tokenProps}
      ref={ref}
      className="react-aria-Token"
      data-selected={isSelected || undefined}>
      {children}
    </span>
  );
}

export interface TokenFieldProps<
  T extends TokenFieldValue = TokenFieldValue
> extends AriaTokenFieldProps<T> {
  label?: ReactNode;
  description?: ReactNode;
  placeholder?: string;
  inputRef?: ForwardedRef<HTMLDivElement>;
  children?: (segment: TokenSegment) => ReactNode;
}

export function TokenField<T extends TokenFieldValue = TokenFieldValue>({
  label,
  description,
  placeholder,
  inputRef,
  children = segment => <Token>{segment.text}</Token>,
  ...props
}: TokenFieldProps<T>) {
  let ref = useObjectRef(inputRef);
  /*- begin highlight -*/
  let state = useTokenFieldState(props);
  let {labelProps, tokenFieldProps, descriptionProps} = useTokenField(
    {...props, label, description},
    state,
    ref
  );
  /*- end highlight -*/
  let {focusProps, isFocused, isFocusVisible} = useFocusRing();

  return (
    <Provider
      values={[
        [LabelContext, {...labelProps, elementType: 'span'}],
        [TextContext, {slots: {description: descriptionProps}}]
      ]}>
      <div
        className="react-aria-TokenField"
        data-disabled={props.isDisabled || undefined}
        data-readonly={props.isReadOnly || undefined}>
        {label && <Label>{label}</Label>}
        <div
          {...mergeProps(tokenFieldProps, focusProps)}
          ref={ref}
          data-placeholder={placeholder}
          className="react-aria-TokenInput inset"
          data-focused={isFocused || undefined}
          data-focus-visible={isFocusVisible || undefined}
          data-disabled={props.isDisabled || undefined}
          data-readonly={props.isReadOnly || undefined}>
          <CompositionRenderBlocker isComposing={state.isComposing}>
            {state.value.segments.map((segment, i) => {
              if (segment.type === 'token') {
                return (
                  <span key={i} data-react-aria-token>
                    {'\u200b'}
                    {children(segment)}
                    {'\u200b'}
                  </span>
                );
              }
              return segment.text;
            })}
            {state.value.segments.at(-1)?.text.endsWith('\n') && <br />}
          </CompositionRenderBlocker>
        </div>
        {description && (
          <Text slot="description" className="field-description">
            {description}
          </Text>
        )}
      </div>
    </Provider>
  );
}
