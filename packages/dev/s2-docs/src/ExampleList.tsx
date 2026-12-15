import bezierEditor from 'url:../pages/react-aria/examples/bezier-editor.png?as=avif&quality=50';
import bezierEditorDark from 'url:../pages/react-aria/examples/bezier-editor-dark.png?as=avif&quality=50';
import {Card, CardPreview, Content, Image, ImageCoordinator, Text} from '@react-spectrum/s2';
import circularDial from 'url:../pages/react-aria/examples/circular-dial.png?as=avif&quality=50';
import circularDialDark from 'url:../pages/react-aria/examples/circular-dial-dark.png?as=avif&quality=50';
import columnView from 'url:../pages/react-aria/examples/column-view.png?as=avif&quality=50';
import columnViewDark from 'url:../pages/react-aria/examples/column-view-dark.png?as=avif&quality=50';
import crud from 'url:../pages/react-aria/examples/crud.png?as=avif&quality=50';
import crudDark from 'url:../pages/react-aria/examples/crud-dark.png?as=avif&quality=50';
import emojiPicker from 'url:../pages/react-aria/examples/emoji-picker.png?as=avif&quality=50';
import emojiPickerDark from 'url:../pages/react-aria/examples/emoji-picker-dark.png?as=avif&quality=50';
import eventCalendar from 'url:../pages/react-aria/examples/event-calendar.png?as=avif&quality=50';
import eventCalendarDark from 'url:../pages/react-aria/examples/event-calendar-dark.png?as=avif&quality=50';
import gradientEditor from 'url:../pages/react-aria/examples/gradient-editor.png?as=avif&quality=50';
import gradientEditorDark from 'url:../pages/react-aria/examples/gradient-editor-dark.png?as=avif&quality=50';
import imageCropper from 'url:../pages/react-aria/examples/image-cropper.png?as=avif&quality=50';
import imageCropperDark from 'url:../pages/react-aria/examples/image-cropper-dark.png?as=avif&quality=50';
import iosList from 'url:../pages/react-aria/examples/ios-list.png?as=avif&quality=50';
import iosListDark from 'url:../pages/react-aria/examples/ios-list-dark.png?as=avif&quality=50';
import kanban from 'url:../pages/react-aria/examples/kanban.png?as=avif&quality=50';
import kanbanDark from 'url:../pages/react-aria/examples/kanban-dark.png?as=avif&quality=50';
import path from 'path';
import photos from 'url:../pages/react-aria/examples/photos.png?as=avif&quality=50';
import photosDark from 'url:../pages/react-aria/examples/photos-dark.png?as=avif&quality=50';
import reorderableTabs from 'url:../pages/react-aria/examples/reorderable-tabs.png?as=avif&quality=50';
import reorderableTabsDark from 'url:../pages/react-aria/examples/reorderable-tabs-dark.png?as=avif&quality=50';
import rippleButton from 'url:../pages/react-aria/examples/ripple-button.png?as=avif&quality=50';
import scrubbableNumberField from 'url:../pages/react-aria/examples/scrubbable-number-field.png?as=avif&quality=50';
import scrubbableNumberFieldDark from 'url:../pages/react-aria/examples/scrubbable-number-field-dark.png?as=avif&quality=50';
import seatMap from 'url:../pages/react-aria/examples/seat-map.png?as=avif&quality=50';
import seatMapDark from 'url:../pages/react-aria/examples/seat-map-dark.png?as=avif&quality=50';
import {size, style} from '@react-spectrum/s2/style' with {type: 'macro'};
import slideCanvas from 'url:../pages/react-aria/examples/slide-canvas.png?as=avif&quality=50';
import slideCanvasDark from 'url:../pages/react-aria/examples/slide-canvas-dark.png?as=avif&quality=50';
import splitPane from 'url:../pages/react-aria/examples/split-pane.png?as=avif&quality=50';
import splitPaneDark from 'url:../pages/react-aria/examples/split-pane-dark.png?as=avif&quality=50';
import spreadsheet from 'url:../pages/react-aria/examples/spreadsheet.png?as=avif&quality=50';
import spreadsheetDark from 'url:../pages/react-aria/examples/spreadsheet-dark.png?as=avif&quality=50';
import starRating from 'url:../pages/react-aria/examples/star-rating.png?as=avif&quality=50';
import starRatingDark from 'url:../pages/react-aria/examples/star-rating-dark.png?as=avif&quality=50';
import swipeableTabs from 'url:../pages/react-aria/examples//swipeable-tabs.png?as=avif&quality=50';
import swipeableTabsDark from 'url:../pages/react-aria/examples//swipeable-tabs-dark.png?as=avif&quality=50';
import timelineEditor from 'url:../pages/react-aria/examples/timeline-editor.png?as=avif&quality=50';
import timelineEditorDark from 'url:../pages/react-aria/examples/timeline-editor-dark.png?as=avif&quality=50';
import weekCalendar from 'url:../pages/react-aria/examples/week-calendar.png?as=avif&quality=50';
import weekCalendarDark from 'url:../pages/react-aria/examples/week-calendar-dark.png?as=avif&quality=50';

export const images: Record<string, [string, string]> = {
  'bezier-editor': [bezierEditor, bezierEditorDark],
  'circular-dial': [circularDial, circularDialDark],
  'column-view': [columnView, columnViewDark],
  'ios-list': [iosList, iosListDark],
  'emoji-picker': [emojiPicker, emojiPickerDark],
  'event-calendar': [eventCalendar, eventCalendarDark],
  'gradient-editor': [gradientEditor, gradientEditorDark],
  'image-cropper': [imageCropper, imageCropperDark],
  kanban: [kanban, kanbanDark],
  photos: [photos, photosDark],
  crud: [crud, crudDark],
  'reorderable-tabs': [reorderableTabs, reorderableTabsDark],
  'ripple-button': [rippleButton, rippleButton],
  'scrubbable-number-field': [scrubbableNumberField, scrubbableNumberFieldDark],
  'seat-map': [seatMap, seatMapDark],
  'slide-canvas': [slideCanvas, slideCanvasDark],
  'split-pane': [splitPane, splitPaneDark],
  spreadsheet: [spreadsheet, spreadsheetDark],
  'star-rating': [starRating, starRatingDark],
  'swipeable-tabs': [swipeableTabs, swipeableTabsDark],
  'timeline-editor': [timelineEditor, timelineEditorDark],
  'week-calendar': [weekCalendar, weekCalendarDark]
};

export function ExampleList({tag, pages}) {
  let lowerTag = tag?.toLowerCase();
  let examples = pages
    .filter(
      page =>
        page.name.startsWith('react-aria/examples/') &&
        !page.name.endsWith('index') &&
        (!lowerTag || page.exports?.keywords?.some(k => k.toLowerCase() === lowerTag))
    )
    .sort((a, b) => getTitle(a).localeCompare(getTitle(b)));

  return (
    <ul
      itemScope
      itemType="https://schema.org/ItemList"
      className={style({
        display: 'grid',
        gridTemplateColumns: `repeat(auto-fit, ${size(240)})`,
        gap: 24,
        marginTop: 32,
        padding: 0,
        listStyleType: 'none',
        justifyContent: {
          default: 'center',
          lg: 'start'
        }
      })}>
      <meta itemProp="name" content="Examples" />
      <ImageCoordinator>
        {examples.map(example => (
          <li
            key={example.url}
            itemProp="itemListElement"
            itemScope
            itemType="https://schema.org/ListItem">
            <div
              className={style({display: 'contents'})}
              itemProp="item"
              itemScope
              itemType="https://schema.org/TechArticle">
              <meta itemProp="url" content={example.url} />
              <Card href={example.url}>
                <CardPreview>
                  <ExampleImage name={example.name} itemProp="image" />
                </CardPreview>
                <Content>
                  <Text slot="title" itemProp="headline">
                    {getTitle(example)}
                  </Text>
                  {example.exports?.description ? (
                    <Text slot="description" itemProp="description">
                      {example.exports?.description}
                    </Text>
                  ) : null}
                </Content>
              </Card>
            </div>
          </li>
        ))}
      </ImageCoordinator>
    </ul>
  );
}

const getTitle = example => example.tableOfContents?.[0]?.title;

const image = style({
  width: 'full',
  aspectRatio: '3/2',
  objectFit: 'cover',
  userSelect: 'none',
  pointerEvents: 'none'
});

export function ExampleImage({name, itemProp}: {name: string; itemProp?: string}) {
  let img = images[path.basename(name)];
  if (!Array.isArray(img)) {
    return <Image src={img} alt="" styles={image} />;
  }

  let [light, dark] = img;
  return (
    <Image
      src={[
        {srcSet: light, colorScheme: 'light'},
        {srcSet: dark, colorScheme: 'dark'}
      ]}
      alt=""
      itemProp={itemProp}
      styles={image}
    />
  );
}
