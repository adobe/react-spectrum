/*
 * Copyright 2024 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {
  ArbitraryProperty,
  ColorProperty,
  createTheme,
  css,
  ExpandedProperty,
  getVersionPostfix,
  scrollFade
} from '../style-macro';
import {baseColor, color, colorTokenToString, style} from '../spectrum-theme';

function testStyle(...args) {
  let css;
  let js = style.apply(
    {
      addAsset({content}) {
        css = content;
      }
    },
    args
  );
  return {css, js};
}

describe('style-macro', () => {
  it('should handle nested css conditions', () => {
    let {css, js} = testStyle({
      marginTop: {
        ':first-child': {
          default: 4,
          lg: 8
        }
      }
    });

    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a, _.b, _.c;

@layer _.b {
  .Jbs:first-child {
    margin-top: 0.25rem;
  }
}

@layer _.c.p {
  @media (min-width: 64rem) {
    .Jbpv:first-child {
      margin-top: 0.5rem;
    }
  }
}

.-macro-static-M7ee0c {
        --macro-data-M7ee0c: {"style":{"marginTop":{":first-child":{"default":4,"lg":8}}},"loc":"undefined:undefined:undefined"};
      }

"
`);
    expect(js).toMatchInlineSnapshot(`" Jbs Jbpv -macro-static-M7ee0c"`);
  });

  it('should support self references', () => {
    let {css, js} = testStyle({
      borderWidth: 2,
      paddingX: 'edge-to-text',
      width: 'calc(200px - self(borderStartWidth) - self(paddingStart))'
    });

    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a;

@layer _.a {
  ._kc {
    border-top-width: 2px;
  }


  .hc {
    border-bottom-width: 2px;
  }


  .mCPFGYc {
    border-inline-start-width: var(--m);
  }


  .lc {
    border-inline-end-width: 2px;
  }


  .SMBFGYc {
    padding-inline-start: var(--S);
  }


  .Rv {
    padding-inline-end: calc(var(--F, var(--M)) * 3 / 8);
  }


  .ZjUQgKd {
    width: calc(200px - var(--m) - var(--S));
  }


  .-m_-mc {
    --m: 2px;
  }


  .-S_-Sv {
    --S: calc(var(--F, var(--M)) * 3 / 8);
  }
}

.-macro-static-XyXHYc {
        --macro-data-XyXHYc: {"style":{"borderWidth":2,"paddingX":"edge-to-text","width":"calc(200px - self(borderStartWidth) - self(paddingStart))"},"loc":"undefined:undefined:undefined"};
      }

"
`);

    expect(js).toMatchInlineSnapshot(
      `" _kc hc mCPFGYc lc SMBFGYc Rv ZjUQgKd -m_-mc -S_-Sv -macro-static-XyXHYc"`
    );
  });

  it('should support allowed overrides', () => {
    let {js} = testStyle(
      {
        backgroundColor: 'gray-400',
        color: 'black'
      },
      ['backgroundColor']
    );

    let {js: overrides} = testStyle({
      backgroundColor: 'red-400',
      color: 'green-400'
    });

    expect(js()).toMatchInlineSnapshot(`"  gw pg -macro-dynamic-1c9iydg"`);
    expect(overrides).toMatchInlineSnapshot(`" g8tmWqb pHJ3AUd -macro-static-CQ0G9d"`);
    expect(js({}, overrides)).toMatchInlineSnapshot(
      `"  g8tmWqb -macro-static-CQ0G9d pg -macro-dynamic-120kty1"`
    );
  });

  it('should support allowed overrides for properties that expand into multiple', () => {
    let {js} = testStyle(
      {
        translateX: 32
      },
      ['translateX']
    );

    let {js: overrides} = testStyle({
      translateX: 40
    });

    expect(js()).toMatchInlineSnapshot(`"  -_7PloMd-B __Ya -macro-dynamic-133gtcl"`);
    expect(overrides).toMatchInlineSnapshot(`" -_7PloMd-D __Ya -macro-static-peO6Cc"`);
    expect(js({}, overrides)).toMatchInlineSnapshot(
      `"  -_7PloMd-D __Ya -macro-static-peO6Cc -macro-dynamic-1n5i5y0"`
    );
  });

  it('should support allowed overrides for shorthands', () => {
    let {js} = testStyle(
      {
        padding: 32
      },
      ['padding']
    );

    let {js: overrides} = testStyle({
      padding: 40
    });

    expect(js()).toMatchInlineSnapshot(`"  Tk Qk Sk Rk -macro-dynamic-2qnlid"`);
    expect(overrides).toMatchInlineSnapshot(`" Tm Qm Sm Rm -macro-static-XwUoCb"`);
    expect(js({}, overrides)).toMatchInlineSnapshot(
      `"  Tm Qm Sm Rm -macro-static-XwUoCb -macro-dynamic-1idiihy"`
    );
  });

  it('should support allowed overrides for fontSize', () => {
    let {js} = testStyle(
      {
        fontSize: 'heading-3xl'
      },
      ['fontSize']
    );

    let {js: overrides} = testStyle({
      fontSize: 'ui-xs'
    });

    expect(js()).toMatchInlineSnapshot(`"  -_6BNtrc-woabcc vx -macro-dynamic-ff8j3o"`);
    expect(overrides).toMatchInlineSnapshot(`" -_6BNtrc-a vx -macro-static-yzeAgb"`);
    expect(js({}, overrides)).toMatchInlineSnapshot(
      `"  -_6BNtrc-a vx -macro-static-yzeAgb -macro-dynamic-1e1ud1l"`
    );
  });

  it("should support allowed overrides for values that aren't defined", () => {
    let {js} = testStyle(
      {
        backgroundColor: 'gray-300'
      },
      ['minWidth']
    );

    let {js: overrides} = testStyle({
      minWidth: 32
    });

    expect(js()).toMatchInlineSnapshot(`"  gE -macro-dynamic-nrt5zv"`);
    expect(overrides).toMatchInlineSnapshot(`" Nk -macro-static-Kog95d"`);
    expect(js({}, overrides)).toMatchInlineSnapshot(
      `"  Nk -macro-static-Kog95d gE -macro-dynamic-1quk960"`
    );
  });

  it('should support runtime conditions', () => {
    let {js, css} = testStyle({
      backgroundColor: {
        default: 'gray-100',
        isHovered: 'gray-200',
        isPressed: 'gray-300'
      },
      color: {
        default: 'gray-800',
        isHovered: 'gray-900',
        isPressed: 'gray-1000'
      }
    });

    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a;

@layer _.a {
  .gH {
    background-color: light-dark(rgb(233, 233, 233), rgb(44, 44, 44));
  }


  .gF {
    background-color: light-dark(rgb(225, 225, 225), rgb(50, 50, 50));
  }


  .gE {
    background-color: light-dark(rgb(218, 218, 218), rgb(57, 57, 57));
  }


  .pt {
    color: light-dark(rgb(41, 41, 41), rgb(219, 219, 219));
  }


  .po {
    color: light-dark(rgb(19, 19, 19), rgb(242, 242, 242));
  }


  .pm {
    color: light-dark(rgb(0, 0, 0), rgb(255, 255, 255));
  }
}

"
`);

    expect(js({})).toMatchInlineSnapshot(`"  gH pt -macro-dynamic-mm2b2a"`);
    expect(js({isHovered: true})).toMatchInlineSnapshot(`"  gF po -macro-dynamic-d255cr"`);
    expect(js({isPressed: true})).toMatchInlineSnapshot(`"  gE pm -macro-dynamic-1t3v8rc"`);
  });

  it('should support nested runtime conditions', () => {
    let {js, css} = testStyle({
      backgroundColor: {
        default: 'gray-100',
        isHovered: 'gray-200',
        isSelected: {
          default: 'blue-800',
          isHovered: 'blue-900'
        }
      }
    });

    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a;

@layer _.a {
  .gH {
    background-color: light-dark(rgb(233, 233, 233), rgb(44, 44, 44));
  }


  .gF {
    background-color: light-dark(rgb(225, 225, 225), rgb(50, 50, 50));
  }


  .g_h {
    background-color: light-dark(rgb(75, 117, 255), rgb(64, 105, 253));
  }


  .g3 {
    background-color: light-dark(rgb(59, 99, 251), rgb(86, 129, 255));
  }
}

"
`);
    expect(js({})).toMatchInlineSnapshot(`"  gH -macro-dynamic-9kcxoe"`);
    expect(js({isHovered: true})).toMatchInlineSnapshot(`"  gF -macro-dynamic-1ue2gjg"`);
    expect(js({isSelected: true})).toMatchInlineSnapshot(`"  g_h -macro-dynamic-1r7mchp"`);
    expect(js({isSelected: true, isHovered: true})).toMatchInlineSnapshot(
      `"  g3 -macro-dynamic-11zehxl"`
    );
  });

  it('should support variant runtime conditions', () => {
    let {js} = testStyle({
      backgroundColor: {
        variant: {
          accent: 'accent-1000',
          primary: 'gray-1000',
          secondary: 'gray-400'
        }
      }
    });

    expect(js({variant: 'accent'})).toMatchInlineSnapshot(`"  gY -macro-dynamic-nrmd67"`);
    expect(js({variant: 'primary'})).toMatchInlineSnapshot(`"  gjQquMe -macro-dynamic-ucrox5"`);
    expect(js({variant: 'secondary'})).toMatchInlineSnapshot(`"  gw -macro-dynamic-nrc5xp"`);
  });

  it('supports runtime conditions nested inside css conditions', () => {
    let {css, js} = testStyle({
      color: {
        forcedColors: {
          default: 'ButtonText',
          isSelected: 'HighlightText'
        }
      }
    });

    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a, _.b;

@layer _.b.l {
  @media (forced-colors: active) {
    .plb {
      color: ButtonText;
    }
  }


  @media (forced-colors: active) {
    .ple {
      color: HighlightText;
    }
  }
}

"
`);

    expect(js({})).toMatchInlineSnapshot(`"  plb -macro-dynamic-hws7n1"`);
    expect(js({isSelected: true})).toMatchInlineSnapshot(`"  ple -macro-dynamic-3pbzbk"`);
  });

  it('inherits parent default when nested branch has no default key', () => {
    let {css, js} = testStyle({
      color: {
        forcedColors: {
          default: 'ButtonText',
          variant: {
            highlight: {isSelected: 'HighlightText'}
          }
        }
      }
    });
    // forcedColors.default should apply when variant=highlight but !isSelected
    expect(css).toContain('ButtonText');
    expect(js({variant: 'highlight'})).toMatchInlineSnapshot(`"  plb -macro-dynamic-hws7n1"`);
    expect(js({variant: 'highlight', isSelected: true})).toMatchInlineSnapshot(
      `"  ple -macro-dynamic-3pbzbk"`
    );
  });

  it('should expand shorthand properties to longhands', () => {
    let {js, css} = testStyle({
      padding: 24
    });

    expect(js).toMatchInlineSnapshot(`" Th Qh Sh Rh -macro-static-Dy30x"`);
    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a;

@layer _.a {
  .Th {
    padding-top: 24px;
  }


  .Qh {
    padding-bottom: 24px;
  }


  .Sh {
    padding-inline-start: 24px;
  }


  .Rh {
    padding-inline-end: 24px;
  }
}

.-macro-static-Dy30x {
        --macro-data-Dy30x: {"style":{"padding":24},"loc":"undefined:undefined:undefined"};
      }

"
`);
  });

  it('should support colors with opacity', () => {
    let {css} = testStyle({
      backgroundColor: 'blue-1000/50'
    });

    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a;

@layer _.a {
  .gpQzfVb {
    background-color: rgb(from light-dark(rgb(39, 77, 234), rgb(105, 149, 254)) r g b / 50%);
  }
}

.-macro-static-PLQBod {
        --macro-data-PLQBod: {"style":{"backgroundColor":"blue-1000/50"},"loc":"undefined:undefined:undefined"};
      }

"
`);
  });

  it('should support setting css variables', () => {
    let {css} = testStyle({
      '--foo': {
        type: 'backgroundColor',
        value: 'gray-300'
      }
    });

    expect(css).toMatchInlineSnapshot(`
"@layer _.prose, _.a;

@layer _.a {
  .-FUeYm-gE {
    --foo: light-dark(rgb(218, 218, 218), rgb(57, 57, 57));
  }
}

.-macro-static-F0BVjb {
        --macro-data-F0BVjb: {"style":{"--foo":{"type":"backgroundColor","value":"gray-300"}},"loc":"undefined:undefined:undefined"};
      }

"
`);
  });

  it('should preserve forcedColors on color token references like focus-ring', () => {
    let {css: defaultCss} = testStyle({
      outlineColor: 'focus-ring'
    });
    expect(defaultCss).toContain('@media (forced-colors: active)');
    expect(defaultCss).toContain('outline-color: Highlight;');

    // Explicit unconditional forcedColors override should still replace focus-ring's Highlight
    let {css: overrideCss} = testStyle({
      outlineColor: {
        default: 'focus-ring',
        forcedColors: 'ButtonBorder'
      }
    });
    expect(overrideCss).toContain('outline-color: ButtonBorder;');
    expect(overrideCss).not.toContain('outline-color: Highlight;');

    // Partial conditional forcedColors override should preserve Highlight for non-matching states
    let {css: partialCss} = testStyle({
      outlineColor: {
        default: 'focus-ring',
        forcedColors: {
          isDisabled: 'GrayText'
        }
      }
    });
    expect(partialCss).toContain('outline-color: Highlight;');
    expect(partialCss).toContain('outline-color: GrayText;');
  });

  it('should not let a later default or variant key strip unrelated earlier conditions', () => {
    let {js: reversedDefault} = testStyle({
      backgroundColor: {
        isSelected: baseColor('accent-900'),
        default: 'gray-100'
      }
    });
    let {js: accent900} = testStyle({backgroundColor: 'accent-900'});
    let accentClass = accent900.trim().split(' ')[0];
    expect(reversedDefault({isSelected: true})).toContain(accentClass);

    let {js: variantOverride} = testStyle({
      color: {
        default: {
          variant: {
            primary: 'gray-900',
            secondary: 'gray-700'
          }
        },
        variant: {
          primary: 'blue-900'
        }
      }
    });
    let {js: blue900} = testStyle({color: 'blue-900'});
    let {js: gray700} = testStyle({color: 'gray-700'});
    expect(variantOverride({variant: 'primary'})).toContain(blue900.trim().split(' ')[0]);
    expect(variantOverride({variant: 'secondary'})).toContain(gray700.trim().split(' ')[0]);
  });

  it('should inherit parent default into boolean runtime branches without a default', () => {
    let {js} = testStyle({
      borderColor: {
        default: 'gray-800',
        isSelected: {
          isEmphasized: 'accent-900',
          forcedColors: 'Highlight'
        }
      }
    });
    let {js: gray800} = testStyle({borderColor: 'gray-800'});
    let {js: accent900} = testStyle({borderColor: 'accent-900'});
    let grayClass = gray800.trim().split(' ')[0];
    let accentClass = accent900.trim().split(' ')[0];

    expect(js({isSelected: true, isEmphasized: false})).toContain(grayClass);
    expect(js({isSelected: true, isEmphasized: true})).toContain(accentClass);
  });

  it('should handle function shorthands, duplicate CSS properties, hyphenated properties, and self() in allowedOverrides', () => {
    // Function shorthand
    let {js: fnShorthand} = testStyle({transition: 'colors'}, ['transition']);
    let {js: fnOverride} = testStyle({transition: 'default'});
    expect(fnShorthand({}, fnOverride)).toContain(fnOverride.trim().split(' ')[0]);

    // Duplicate CSS properties across translateX/translateY and display/lineClamp (which also emits -webkit-box-orient)
    let {js: dupProps} = testStyle({translate: 8, display: 'flex', lineClamp: 2}, [
      'translate',
      'display',
      'lineClamp'
    ]);
    let {js: dupOverride} = testStyle({translate: 4});
    expect(dupProps({}, dupOverride)).toContain(dupOverride.trim().split(' ')[0]);

    // Hyphenated custom property
    let {js: customProp} = testStyle(
      {'--s2-container-bg': {type: 'backgroundColor', value: 'gray-100'}},
      ['--s2-container-bg']
    );
    let {js: customOverride} = testStyle({
      '--s2-container-bg': {type: 'backgroundColor', value: 'blue-500'}
    });
    let baseCustomClass = customProp().trim().split(' ')[0];
    let overrideCustomClass = customOverride.trim().split(' ')[0];
    expect(customProp({}, customOverride)).toContain(overrideCustomClass);
    expect(customProp({}, customOverride)).not.toContain(baseCustomClass);

    // self() dependency variable override in both directions
    let {js: selfBase} = testStyle({height: 32, borderRadius: 'pill'}, ['height']);
    let {js: plainHeightOverride} = testStyle({height: 48});
    let {js: selfHeightOverride} = testStyle({height: 48, borderRadius: 'pill'});
    let baseDepVarClass = selfBase()
      .trim()
      .split(/\s+/)
      .find(c => c.startsWith('-F_-'));
    let overrideDepVarClass = selfHeightOverride
      .trim()
      .split(/\s+/)
      .find(c => c.startsWith('-F_-'));

    expect(baseDepVarClass).toBeDefined();
    expect(overrideDepVarClass).toBeDefined();
    // Plain height override drops the base --F variable so pill falls back cleanly
    expect(selfBase({}, plainHeightOverride)).not.toContain(baseDepVarClass);
    expect(selfBase({}, plainHeightOverride)).toContain(plainHeightOverride.trim().split(' ')[0]);
    // Override with self(height) retains its own --F variable so height: var(--F) resolves
    expect(selfBase({}, selfHeightOverride)).toContain(overrideDepVarClass);
    expect(selfBase({}, selfHeightOverride)).not.toContain(baseDepVarClass);
  });

  it('should guard dev currentRules inside allowedOverrides branches', () => {
    let {js} = testStyle({backgroundColor: 'gray-400', color: 'black'}, ['backgroundColor']);
    expect(js.toString()).toMatch(
      /if \(!o_backgroundColor\) \{\s+rules \+= '[^']+'; currentRules\["backgroundColor"\] = "gray-400";\s+\}/
    );
  });

  it('should generate correct block, single-edge, and RTL rules in scrollFade', () => {
    let assets = [];
    let ctx = {
      addAsset({content}) {
        assets.push(content);
      }
    };

    scrollFade.call(ctx, {y: 24, inset: 56});
    let yCss = assets[assets.length - 1];
    expect(yCss).toContain('calc(var(--scroll-fade-top, 80px) - 24px)');
    expect(yCss).toContain('calc(var(--scroll-fade-bottom, calc(100% - 80px)) + 24px) 100%');
    expect(yCss).not.toContain('+ 56px');

    assets = [];
    scrollFade.call(ctx, {bottom: 24, start: 16, inset: 56});
    let singleEdgeCss = assets[assets.length - 1];
    expect(singleEdgeCss).toContain('black 0px,');
    expect(singleEdgeCss).toContain('--scroll-fade-left-edge: 72px;');
    expect(singleEdgeCss).toContain('--scroll-fade-right-edge: 0px;');

    assets = [];
    scrollFade.call(ctx, {x: 24});
    let xCss = assets[assets.length - 1];
    expect(xCss).toMatch(
      /&:dir\(rtl\)\s*\{\s*animation-range:\s*calc\(100% - var\(--scroll-fade-left-size\)\) 100%, 0px var\(--scroll-fade-right-size\);/
    );
  });

  it('should reject out-of-range and non-scale color stops in baseColor', () => {
    expect(() => testStyle({backgroundColor: baseColor('transparent-white-1000')})).toThrow(
      'transparent-white-1000 does not support states'
    );
    expect(() => testStyle({backgroundColor: baseColor('LinkText')})).toThrow(
      'LinkText does not support states'
    );
    expect(() => testStyle({backgroundColor: baseColor('transparent-white-900')})).not.toThrow();
  });

  it('should produce collision-free CSS-safe version postfixes', () => {
    let v110 = getVersionPostfix('1.1.0');
    let v1100 = getVersionPostfix('1.10.0');
    let v101 = getVersionPostfix('1.0.1');
    expect(new Set([v110, v1100, v101]).size).toBe(3);

    for (let v of [
      '1.10.0',
      '1.10.0-alpha.1',
      '1.10.0-nightly-20260401',
      '1.10.0-nightly.1',
      'nightly'
    ]) {
      expect(getVersionPostfix(v)).toMatch(/^-[a-zA-Z0-9_-]+$/);
    }
  });

  it('should namespace css() classes and include layer in their hash', () => {
    let defaultLayer = css('color: red;');
    let customLayer = css('color: red;', 'custom');
    expect(defaultLayer).toMatch(/^-css-[a-zA-Z0-9]+$/);
    expect(customLayer).toMatch(/^-css-[a-zA-Z0-9]+$/);
    expect(defaultLayer).not.toBe(customLayer);
  });

  it('should emit flat, non-oscillating :lang() layers for semantic fontWeight tokens', () => {
    let heading = testStyle({fontWeight: 'heading'});
    expect(heading.css).toContain('font-weight: 800;');
    expect(heading.css).toMatch(/:lang\(ja, ko, zh\) \{\s+font-weight: 700;/);
    expect(heading.css).not.toMatch(/:lang\([^)]*\):lang\(/);
    expect(heading.css).not.toContain('@layer _.c');

    let title = testStyle({fontWeight: 'title'});
    expect(title.css).toContain('font-weight: 700;');
    expect(title.css).toMatch(/:lang\(ja, ko, zh\) \{\s+font-weight: 500;/);
    expect(title.css).not.toMatch(/:lang\([^)]*\):lang\(/);
    expect(title.css).not.toContain('@layer _.c');

    let detail = testStyle({fontWeight: 'detail'});
    expect(detail.css).toContain('font-weight: 500;');
    expect(detail.css).not.toContain(':lang(');
    expect(detail.css).not.toContain('@layer _.b');
  });

  it('should support shorthand types on custom properties and throw on unknown properties', () => {
    let {css: padCss} = testStyle({
      '--my-pad': {type: 'padding', value: 8},
      '--my-radius': {type: 'borderRadius', value: 'sm'}
    });
    expect(padCss).toContain('--my-pad: 8px;');
    expect(padCss).toContain('--my-radius: 0.25rem;');

    expect(() => testStyle({'--my-font': {type: 'font', value: 'body'}})).toThrow(
      'Style properties that expand into multiple CSS properties cannot be set as CSS variables.'
    );
    expect(() => testStyle({'--my-translate': {type: 'translate', value: 8}})).toThrow(
      'Style properties that expand into multiple CSS properties cannot be set as CSS variables.'
    );
    expect(() => testStyle({'--my-bogus': {type: 'bogus', value: 8}})).toThrow(
      'Unknown property bogus'
    );
    expect(() => testStyle({bogus: 'x'})).toThrow('Unknown property bogus');
    expect(() => testStyle({toString: 'x'})).toThrow('Unknown property toString');
  });

  it('should not attach condition keys directly onto array values in dev currentRules', () => {
    let {js} = testStyle({
      gridTemplateColumns: {
        default: ['1fr'],
        isExpanded: ['1fr', '1fr'],
        sm: ['2fr']
      }
    });
    expect(js.toString()).toContain('!Array.isArray(currentRules["gridTemplateColumns"])');
    expect(() => js({isExpanded: false})).not.toThrow();
    expect(() => js({isExpanded: true})).not.toThrow();
  });

  it('should not emit duplicate forcedColors classes under DOCS_ENV', () => {
    let prevDocsEnv = process.env.DOCS_ENV;
    process.env.DOCS_ENV = '1';
    try {
      jest.isolateModules(() => {
        let {style: docsStyle} = require('../spectrum-theme');
        let runDocsStyle = (...args) => {
          let css;
          let js = docsStyle.apply(
            {
              addAsset({content}) {
                css = content;
              }
            },
            args
          );
          return {css, js};
        };

        let staticRes = runDocsStyle({
          color: {default: 'gray-800', forcedColors: 'ButtonText'}
        });
        let staticClasses = staticRes.js.trim().split(/\s+/);
        expect(new Set(staticClasses).size).toBe(staticClasses.length);
        expect(staticRes.css).toContain('@media (forced-colors: active)');
        expect(staticRes.css).toContain(':is([data-hcm], [data-hcm] *)');

        let dynamicRes = runDocsStyle({
          color: {
            forcedColors: {
              default: 'ButtonText',
              isSelected: 'HighlightText'
            }
          }
        });
        let selectedClasses = dynamicRes.js({isSelected: true}).trim().split(/\s+/);
        let defaultClasses = dynamicRes.js({isSelected: false}).trim().split(/\s+/);
        expect(new Set(selectedClasses).size).toBe(selectedClasses.length);
        expect(new Set(defaultClasses).size).toBe(defaultClasses.length);
        expect(dynamicRes.css).toContain('@media (forced-colors: active)');
        expect(dynamicRes.css).toContain(':is([data-hcm], [data-hcm] *)');

        let nestedPseudo = runDocsStyle({
          color: {
            ':hover': {
              forcedColors: 'Highlight'
            }
          }
        });
        let pseudoClasses = nestedPseudo.js.trim().split(/\s+/);
        expect(new Set(pseudoClasses).size).toBe(pseudoClasses.length);
        expect(nestedPseudo.css).toMatch(
          /@media \(forced-colors: active\) \{\s+\.[^\s]+:hover \{\s+color: var\(--hcm-highlight, Highlight\);/
        );
        expect(nestedPseudo.css).toMatch(
          /:is\(\[data-hcm\], \[data-hcm\] \*\):hover \{\s+color: var\(--hcm-highlight, Highlight\);/
        );
      });
    } finally {
      if (prevDocsEnv === undefined) {
        delete process.env.DOCS_ENV;
      } else {
        process.env.DOCS_ENV = prevDocsEnv;
      }
    }
  });

  it('should support numeric 0 opacity in colorTokenToString', () => {
    expect(colorTokenToString({type: 'color', light: '#fff', dark: '#000'}, 0)).toBe(
      'rgb(from light-dark(#fff, #000) r g b / 0%)'
    );
    expect(colorTokenToString({type: 'color', light: '#fff', dark: '#000'}, '')).toBe(
      'light-dark(#fff, #000)'
    );
  });

  it('should validate color names in ColorProperty and color()', () => {
    let prop = new ColorProperty('color', {red: '#f00'});
    expect(prop.toCSSValue('red/0')).toBe('rgb(from #f00 r g b / 0%)');
    expect(() => prop.toCSSValue('unknown')).toThrow('Invalid style value: unknown');
    expect(() => prop.toCSSValue('unknown/50')).toThrow('Invalid style value: unknown');
    expect(() => prop.toCSSValue('toString')).toThrow('Invalid style value: toString');
    expect(() => testStyle({fontWeight: 'toString'})).toThrow('Invalid style value: toString');

    expect(() => color('not-a-color')).toThrow('Invalid color not-a-color');
    expect(() => color('toString')).toThrow('Invalid color toString');
    expect(() => testStyle({color: 'gray-800'}, ['toString'])).toThrow(
      'Invalid property toString in allowedOverrides'
    );
  });

  it('should pass array and null values directly to function shorthands', () => {
    let customStyle = createTheme({
      properties: {
        gridTemplateColumns: new ArbitraryProperty('gridTemplateColumns', v =>
          Array.isArray(v) ? v.join(' ') : String(v)
        ),
        gridTemplateRows: new ArbitraryProperty('gridTemplateRows', v =>
          v === null ? 'none' : String(v)
        )
      },
      conditions: {},
      shorthands: {
        gridTracks: value => ({
          gridTemplateColumns: value ?? 'none',
          gridTemplateRows: value === null ? null : 'auto'
        })
      }
    });

    let css = '';
    customStyle.call(
      {
        addAsset({content}) {
          css = content;
        }
      },
      {
        gridTracks: {
          default: ['1fr', '2fr'],
          isEmpty: null
        }
      }
    );
    expect(css).toContain('grid-template-columns: 1fr 2fr;');
    expect(css).toContain('grid-template-columns: none;');
    expect(css).toContain('grid-template-rows: none;');
  });

  it('should accept any Property subclass as mapping in ExpandedProperty', () => {
    let arbitrary = new ArbitraryProperty('gap', v => `${v}px`);
    let expanded = new ExpandedProperty(
      ['rowGap', 'columnGap'],
      v => ({rowGap: v, columnGap: v}),
      arbitrary
    );
    expect(expanded.toCSSValue(12)).toBe('12px');
    expect(expanded.toCSSProperties(null, expanded.toCSSValue(12))).toEqual([
      {rowGap: '12px', columnGap: '12px'}
    ]);
  });

  it('should reset compiler state if an error is thrown mid-compilation', () => {
    let widthCalls = 0;
    let throwingThemeStyle = createTheme({
      properties: {
        width: new ArbitraryProperty('width', v => {
          widthCalls++;
          if (widthCalls === 2) {
            throw new Error('dep boom');
          }
          return String(v);
        }),
        height: new ArbitraryProperty('height')
      },
      conditions: {},
      shorthands: {}
    });

    // Trigger an error while isCompilingDependencies is active inside the self() dependency pass.
    expect(() =>
      throwingThemeStyle.call(
        {addAsset() {}},
        {
          width: '10px',
          height: 'calc(self(width) * 2)'
        }
      )
    ).toThrow('dep boom');

    // Trigger an error inside toJS() while conditionStack has pushed conditions.
    expect(() =>
      throwingThemeStyle.call(
        {addAsset() {}},
        {
          height: {
            isActive: {
              ':hover': [
                {
                  toJSON() {
                    throw new Error('toJS boom');
                  }
                }
              ]
            }
          }
        }
      )
    ).toThrow('toJS boom');

    // Subsequent compilations must not inherit stale isCompilingDependencies, dependencies, or conditionStack state.
    let nextCss = '';
    let nextFn = throwingThemeStyle.call(
      {
        addAsset({content}) {
          nextCss = content;
        }
      },
      {
        height: {default: '10px', isSelected: '20px'}
      }
    );
    expect(nextCss).toContain('height: 10px;');
    expect(nextCss).not.toContain('--');
    expect(nextFn.toString()).toContain('currentRules["height"] = "10px"');
    expect(nextFn.toString()).not.toContain('isActive');
    expect(nextFn.toString()).not.toContain(':hover');
  });

  it('should allow top left as a transformOrigin value', () => {
    let {css} = testStyle({transformOrigin: 'top left'});
    expect(css).toContain('transform-origin: top left;');
  });

  it('should attach call-site location to compile-time errors', () => {
    expect(() =>
      style.call({addAsset() {}, loc: {filePath: 'Button.tsx', line: 12, col: 4}}, {paddingLeft: 8})
    ).toThrow('Unknown property paddingLeft. Did you mean "paddingStart"? (at Button.tsx:12:4)');
  });

  it('should suggest aliases and closest matches for unknown properties', () => {
    expect(() => testStyle({paddingLeft: 8})).toThrow(
      'Unknown property paddingLeft. Did you mean "paddingStart"?'
    );
    expect(() => testStyle({marginRight: 8})).toThrow(
      'Unknown property marginRight. Did you mean "marginEnd"?'
    );
    expect(() => testStyle({start: 0})).toThrow(
      'Unknown property start. Did you mean "insetStart"?'
    );
    expect(() => testStyle({end: 0})).toThrow('Unknown property end. Did you mean "insetEnd"?');
    expect(() => testStyle({gridGap: 8})).toThrow('Unknown property gridGap. Did you mean "gap"?');
    expect(() => testStyle({backgrundColor: 'gray-100'})).toThrow(
      'Unknown property backgrundColor. Did you mean "backgroundColor"?'
    );
    expect(() => testStyle({color: 'gray-800'}, ['paddingLeft'])).toThrow(
      'Invalid property paddingLeft in allowedOverrides. Did you mean "paddingStart"?'
    );
    expect(() => testStyle({width: 'calc(100% - self(paddingLeft))'})).toThrow(
      'self(paddingLeft) is invalid. paddingLeft is not a known property. Did you mean "paddingStart"?'
    );
    expect(() => testStyle({'--bad': 'gray-100'})).toThrow(
      "Invalid value for custom property --bad. Expected {type: '<themeProperty>', value: ...}."
    );

    // Custom theme without physical `left` suggests `insetStart`, and verifies aliases against active theme.
    let logicalThemeStyle = createTheme({
      properties: {
        insetStart: {0: '0px', 8: '8px'}
      },
      conditions: {},
      shorthands: {}
    });
    expect(() => logicalThemeStyle.call({addAsset() {}}, {left: 8})).toThrow(
      'Unknown property left. Did you mean "insetStart"?'
    );
    expect(() => logicalThemeStyle.call({addAsset() {}}, {paddingLeft: 8})).not.toThrow(
      'paddingStart'
    );

    // Unrelated strings should not produce noisy suggestions.
    expect(() => testStyle({bogus: 'x'})).not.toThrow('Did you mean');
    expect(() => testStyle({toString: 'x'})).not.toThrow('Did you mean');
  });

  it('should suggest aliases, numeric tokens, and closest matches for invalid values and colors', () => {
    expect(() => testStyle({alignItems: 'flex-start'})).toThrow(
      'Invalid style value: flex-start for property "alignItems". Did you mean "start"?'
    );
    expect(() => testStyle({borderRadius: '100%'})).toThrow(
      'Invalid style value: 100% for property "borderRadius". Did you mean "full"?'
    );
    expect(() => testStyle({borderRadius: 'md'})).toThrow(
      'Invalid style value: md for property "borderRadius". Did you mean "default"?'
    );
    expect(() => testStyle({padding: '16px'})).toThrow(
      'Invalid style value: 16px for property "padding". Use numeric 16 (or "[16px]" for an arbitrary CSS value).'
    );
    expect(() => testStyle({font: 'bogus'})).toThrow(
      'Invalid style value: bogus for property "font".'
    );
    expect(() => testStyle({width: '16px'})).toThrow(
      'Invalid style value: 16px for property "width". Use numeric 16 (or "[16px]" for an arbitrary CSS value).'
    );
    expect(() => testStyle({backgroundColor: 'blu-900'})).toThrow(
      'Invalid color blu-900 for property "backgroundColor". Did you mean "blue-900"? Use "[...]" for an arbitrary CSS color.'
    );
    expect(() => testStyle({backgroundColor: 'gray-800:hover'})).toThrow(
      'Invalid color state ":hover" in "gray-800:hover" for property "backgroundColor". Did you mean "gray-800:hovered"? Valid states are :hovered, :pressed, and :focused.'
    );
    expect(() => testStyle({backgroundColor: 'gray-800/abc'})).toThrow(
      'Invalid opacity "abc" in color "gray-800/abc" for property "backgroundColor".'
    );
    expect(() => testStyle({backgroundColor: 'gray-800/'})).toThrow(
      'Invalid opacity "" in color "gray-800/" for property "backgroundColor".'
    );
    expect(() => testStyle({backgroundColor: 'gray-800/50/20'})).toThrow(
      'Invalid opacity "50/20" in color "gray-800/50/20" for property "backgroundColor".'
    );
    expect(() => testStyle({backgroundColor: 123})).toThrow(
      'Invalid color 123 for property "backgroundColor". Use "[...]" for an arbitrary CSS color.'
    );
    expect(() => color('blu-900')).toThrow(
      'Invalid color blu-900. Did you mean "blue-900"? Use "[...]" for an arbitrary CSS color.'
    );
    expect(() => color('gray-800/abc')).toThrow(
      'Invalid opacity "abc" in color "gray-800/abc". Expected a numeric percentage (e.g. "gray-800/50").'
    );
    expect(() => color('gray-800/')).toThrow(
      'Invalid opacity "" in color "gray-800/". Expected a numeric percentage (e.g. "gray-800/50").'
    );
    expect(() => color('gray-800/50/20')).toThrow(
      'Invalid opacity "50/20" in color "gray-800/50/20". Expected a numeric percentage (e.g. "gray-800/50").'
    );
    expect(() => color(123)).toThrow('Invalid color 123. Use "[...]" for an arbitrary CSS color.');

    let customColorProp = new ColorProperty('color', {primary: '#000'});
    expect(() => customColorProp.toCSSValue('primary/')).toThrow(
      'Invalid opacity "" in color "primary/" for property "color".'
    );
    expect(() => customColorProp.toCSSValue('primary/50/20')).toThrow(
      'Invalid opacity "50/20" in color "primary/50/20" for property "color".'
    );
    expect(() => customColorProp.toCSSValue(123)).toThrow(
      'Invalid style value: 123 for property "color".'
    );
  });

  it('should reject bare non-boolean runtime keys in conditionalToRules', () => {
    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          hovered: 'gray-200'
        }
      })
    ).toThrow(
      'Invalid condition "hovered" for property "backgroundColor". Did you mean "isHovered" or ":hover"? Bare conditional values require a CSS condition or boolean condition.'
    );

    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          selected: 'gray-200'
        }
      })
    ).toThrow(
      'Invalid condition "selected" for property "backgroundColor". Did you mean "isSelected"? Bare conditional values require a CSS condition or boolean condition.'
    );

    expect(() =>
      testStyle({
        padding: {
          default: 8,
          hovered: 16
        }
      })
    ).toThrow(
      'Invalid condition "hovered" for property "padding". Did you mean "isHovered" or ":hover"?'
    );

    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          forcedColor: 'Highlight'
        }
      })
    ).toThrow(
      'Invalid condition "forcedColor" for property "backgroundColor". Bare conditional values require a CSS condition, boolean condition (e.g. "isHovered"), or a variant map (e.g. {forcedColor: {primary: ..., secondary: ...}}). Did you mean "forcedColors"?'
    );

    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          variant: 'gray-200'
        }
      })
    ).toThrow(
      'Invalid condition "variant" for property "backgroundColor". Bare conditional values require a CSS condition, boolean condition (e.g. "isHovered"), or a variant map (e.g. {variant: {primary: ..., secondary: ...}}).'
    );

    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          toString: 'gray-200'
        }
      })
    ).toThrow('Invalid condition "toString" for property "backgroundColor".');

    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          variant: undefined,
          isHovered: undefined,
          forcedColors: undefined
        }
      })
    ).not.toThrow();

    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          variant: {
            primary: undefined,
            secondary: 'accent'
          }
        }
      })
    ).not.toThrow();

    // Undefined forcedColors override should not strip forcedColors from earlier branches.
    let withoutUndefined = testStyle({
      outlineColor: {
        default: 'focus-ring'
      }
    });
    let withUndefinedForcedColors = testStyle({
      outlineColor: {
        default: 'focus-ring',
        forcedColors: undefined
      }
    });
    expect(withUndefinedForcedColors.css).toContain('forced-colors: active');
    expect(withUndefinedForcedColors.css).toBe(withoutUndefined.css);

    expect(() =>
      testStyle({
        backgroundColor: {
          default: 'gray-100',
          variant: {
            primary: 'accent'
          }
        }
      })
    ).not.toThrow();
  });

  it('should report all compile-time errors in a single pass without duplicating shorthand errors', () => {
    let err;
    try {
      style.call(
        {addAsset() {}, loc: {filePath: 'Card.tsx', line: 24, col: 2}},
        {
          padding: '16px',
          borderRadius: '100%',
          font: 'bogus',
          paddingLeft: 8
        },
        ['marginRight']
      );
    } catch (e) {
      err = e;
    }

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe(
      [
        'Found 5 style errors (at Card.tsx:24:2):',
        '- Invalid style value: 16px for property "padding". Use numeric 16 (or "[16px]" for an arbitrary CSS value).',
        '- Invalid style value: 100% for property "borderRadius". Did you mean "full"?',
        '- Invalid style value: bogus for property "font".',
        '- Unknown property paddingLeft. Did you mean "paddingStart"?',
        '- Invalid property marginRight in allowedOverrides. Did you mean "marginEnd"?'
      ].join('\n')
    );

    // Single shorthand error should still report a single non-bulleted message with loc once.
    expect(() =>
      style.call({addAsset() {}, loc: {filePath: 'Card.tsx', line: 30, col: 4}}, {padding: '16px'})
    ).toThrow(
      'Invalid style value: 16px for property "padding". Use numeric 16 (or "[16px]" for an arbitrary CSS value). (at Card.tsx:30:4)'
    );
  });
});
