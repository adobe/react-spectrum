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

import {baseColor, style} from '../spectrum-theme';
import {css, getVersionPostfix, scrollFade} from '../style-macro';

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
});
