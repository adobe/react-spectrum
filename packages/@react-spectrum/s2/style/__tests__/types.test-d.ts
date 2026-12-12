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

import {control, getAllowedOverrides, staticColor} from '../../src/style-utils';
import {createTheme} from '../style-macro';
import {focusRing, style, type StyleString} from '../index';

export function validUntypedStyles() {
  let staticStr: StyleString<'display' | 'backgroundColor'> = style({
    display: 'flex',
    backgroundColor: 'gray-100'
  });

  let dynamicFn = style({
    backgroundColor: {
      default: 'gray-100',
      isHovered: 'gray-200',
      allowsDragging: 'blue-100',
      forcedColors: 'Background',
      ':first-child': {
        default: 'gray-50',
        lg: 'gray-200'
      },
      '@media (hover: hover)': 'gray-100',
      variant: {
        accent: {
          default: 'accent',
          isHovered: 'accent-subtle'
        },
        neutral: 'neutral'
      }
    },
    gridTemplateColumns: {
      default: ['1fr', 'auto'],
      isCompact: ['auto']
    },
    '--my-bg': {
      type: 'backgroundColor',
      value: {
        default: 'gray-100',
        isHovered: 'gray-200',
        variant: {
          primary: 'accent'
        }
      }
    }
  });
  let dynamicStr: StyleString<'backgroundColor' | 'gridTemplateColumns' | '--my-bg'> = dynamicFn({
    isHovered: true,
    allowsDragging: false,
    isCompact: true,
    variant: 'accent'
  });

  let withSpreads = style({
    ...focusRing(),
    ...control({shape: 'default', icon: true}),
    color: {
      default: 'neutral',
      isHovered: 'accent'
    }
  });
  let spreadStr: string = withSpreads({isHovered: true, isFocusVisible: true, size: 'M'});

  let withStaticColor = style({
    ...staticColor(),
    color: {
      default: 'neutral',
      isHovered: 'accent'
    }
  });
  let staticColorStr: string = withStaticColor({isHovered: true, staticColor: 'white'});

  // Direct Record<string, any> and index-signed property values remain callable
  let directStaticColor = style(staticColor());
  let directStaticColorStr: string = directStaticColor({staticColor: 'white'});
  let spreadOnlyStaticColor = style({...staticColor()});
  let spreadOnlyStaticColorStr: string = spreadOnlyStaticColor({staticColor: 'white'});

  let recordValue: Record<string, any> = {};
  let withRecordProp = style({backgroundColor: recordValue});
  let recordPropStr: StyleString<'backgroundColor'> = withRecordProp({isHovered: true});

  let indexSignedValue: {[k: string]: any; isHovered: 'gray-200'} = {isHovered: 'gray-200'};
  let withIndexSignedProp = style({backgroundColor: indexSignedValue});
  let indexSignedPropStr: StyleString<'backgroundColor'> = withIndexSignedProp({isHovered: true});

  let optionalCustomProp: {'--opt'?: {type: 'color'; value: 'neutral'}} = {};
  let withOptionalCustom = style({
    ...optionalCustomProp,
    display: 'flex'
  });

  let withOverrides = style(
    {
      padding: {
        default: 8,
        isCompact: 4
      }
    },
    getAllowedOverrides()
  );
  let overrideStr: StyleString<'padding'> = withOverrides({isCompact: true}, null);

  let withExplicitOverrides = style({color: 'body'}, [
    'width',
    'marginStart',
    'margin',
    'paddingX',
    '--iconPrimary'
  ]);
  let explicitOverrideStr: StyleString<'color'> = withExplicitOverrides(null, null);

  return [
    staticStr,
    dynamicStr,
    spreadStr,
    staticColorStr,
    directStaticColorStr,
    spreadOnlyStaticColorStr,
    recordPropStr,
    indexSignedPropStr,
    withOptionalCustom,
    overrideStr,
    explicitOverrideStr
  ];
}

export function invalidUntypedStyles() {
  // Invalid value under boolean runtime condition
  style({
    backgroundColor: {
      default: 'gray-100',
      // @ts-expect-error invalid color token under is* condition
      isHovered: 'blue-999'
    }
  });
  style({
    backgroundColor: {
      // @ts-expect-error wrong type under is* condition
      isHovered: 12345
    }
  });

  // Invalid value under variant map
  style({
    backgroundColor: {
      variant: {
        // @ts-expect-error invalid color token inside variant map
        accent: 'blue-999'
      }
    }
  });

  // Invalid value under arbitrary CSS condition
  style({
    marginTop: {
      // @ts-expect-error invalid spacing token under pseudo-selector
      ':first-child': '16px'
    }
  });
  style({
    backgroundColor: {
      // @ts-expect-error invalid color token under @media condition
      '@media (hover: hover)': 'blue-999'
    }
  });

  // Bare values on keys that are neither theme/arbitrary conditions nor is*/allows* booleans
  style({
    backgroundColor: {
      // @ts-expect-error bare value on non-boolean key (must be a variant map)
      hovered: 'gray-200'
    }
  });
  style({
    backgroundColor: {
      // @ts-expect-error typo of forcedColors treated as variant map key
      forcedColor: 'Highlight'
    }
  });
  style({
    gridTemplateColumns: {
      // @ts-expect-error array value cannot be treated as a variant map
      hovered: ['1fr', 'auto']
    }
  });
  style({
    backgroundColor: {
      // @ts-expect-error bare "is" does not match /^is[A-Z]/
      is: 'gray-200'
    }
  });
  style({
    backgroundColor: {
      // @ts-expect-error bare "allows" does not match /^allows[A-Z]/
      allows: 'gray-200'
    }
  });
  style({
    backgroundColor: {
      // @ts-expect-error "is1" does not match /^is[A-Z]/
      is1: 'gray-200'
    }
  });
  style({
    backgroundColor: {
      // @ts-expect-error "is_hovered" does not match /^is[A-Z]/
      is_hovered: 'gray-200'
    }
  });

  // Functions rejected in property values, variant maps, and custom property values
  style({
    // @ts-expect-error function is not a valid style value
    backgroundColor: () => 'gray-100'
  });
  style({
    backgroundColor: {
      // @ts-expect-error function is not a valid variant map
      variant: () => 'gray-100'
    }
  });
  style({
    '--my-bg': {
      type: 'backgroundColor',
      value: {
        // @ts-expect-error function is not a valid custom property variant map
        variant: () => 'gray-100'
      }
    }
  });

  // Unknown top-level style properties
  style({
    display: 'flex',
    // @ts-expect-error unknown top-level property
    paddingLeft: 16
  });
  style({
    // @ts-expect-error unknown top-level property without alias hint
    notAProp: 123
  });
  style({
    // @ts-expect-error unknown numeric top-level property
    0: 'foo'
  });
  style({
    // @ts-expect-error unknown top-level property with conditional object value
    marginLeft: {
      default: 8,
      isHovered: 16
    }
  });

  // Verify exact error-message literal types for known aliases, unknown keys, and custom themes
  style({
    paddingLeft: "Unknown style property 'paddingLeft'. Did you mean 'paddingStart'?",
    borderStartStartRadius:
      "Unknown style property 'borderStartStartRadius'. Did you mean 'borderTopStartRadius'?",
    background: "Unknown style property 'background'. Did you mean 'backgroundColor'?",
    notAProp: "Unknown style property 'notAProp'",
    0: "Unknown style property '0'",
    '--my-bg': {
      type: 'backgroundColor',
      value: 'gray-100',
      extra: "Unknown custom property option 'extra'. Expected 'type' or 'value'."
    }
  });
  style({
    // @ts-expect-error alias key must include Did you mean suggestion
    paddingLeft: "Unknown style property 'paddingLeft'"
  });

  const minimalTheme = createTheme({
    properties: {
      color: ['red', 'blue'] as const
    },
    shorthands: {},
    conditions: {}
  });
  minimalTheme({
    // @ts-expect-error unknown property on custom theme
    paddingLeft: 16
  });
  minimalTheme({
    // Does not suggest 'paddingStart' because minimalTheme does not define it
    paddingLeft: "Unknown style property 'paddingLeft'"
  });
  minimalTheme({
    // @ts-expect-error must not suggest a property absent from the theme
    paddingLeft: "Unknown style property 'paddingLeft'. Did you mean 'paddingStart'?"
  });

  // Custom properties: invalid type, invalid nested value, excess keys
  style({
    '--my-bg': {
      // @ts-expect-error unknown theme property in custom property type
      type: 'bgColor',
      value: 'gray-100'
    }
  });
  style({
    '--my-bg': {
      type: 'backgroundColor',
      value: {
        // @ts-expect-error invalid color token under custom property condition
        isHovered: 'blue-999'
      }
    }
  });
  style({
    '--my-bg': {
      type: 'backgroundColor',
      value: {
        // @ts-expect-error bare value on non-boolean key inside custom property
        hasCheckbox: 'gray-200'
      }
    }
  });
  style({
    '--my-bg': {
      type: 'backgroundColor',
      value: 'gray-100',
      // @ts-expect-error excess property on custom property definition
      extra: 123
    }
  });

  // Validation still works alongside Record<string, any> spreads like staticColor()
  style({
    ...staticColor(),
    backgroundColor: {
      // @ts-expect-error invalid token still caught with staticColor() spread
      isHovered: 'blue-999'
    }
  });
  style({
    ...staticColor(),
    // @ts-expect-error unknown top-level property still caught with staticColor() spread
    paddingLeft: 16
  });

  // Invalid allowedOverrides entries
  style(
    {color: 'body'},
    // @ts-expect-error unknown property in allowedOverrides
    ['paddingLeft']
  );
  style(
    {color: 'body'},
    // @ts-expect-error unknown property in allowedOverrides
    ['notAProp']
  );
}

export function explicitRenderPropStyles() {
  interface RenderProps {
    isHovered: boolean;
    variant: 'accent' | 'neutral';
  }

  let valid = style<RenderProps>({
    backgroundColor: {
      default: 'gray-100',
      isHovered: 'gray-200',
      ':hover': 'gray-300',
      variant: {
        accent: 'accent',
        neutral: 'neutral'
      }
    }
  });

  style<RenderProps>({
    backgroundColor: {
      // @ts-expect-error unknown render prop rejected in explicit style<RenderProps>
      hovered: 'gray-200'
    }
  });
  style<RenderProps>({
    backgroundColor: {
      // @ts-expect-error invalid token rejected in explicit style<RenderProps>
      isHovered: 'blue-999'
    }
  });
  style<RenderProps>({
    // @ts-expect-error unknown top-level property rejected in explicit style<RenderProps>
    paddingLeft: 16
  });

  return valid;
}
