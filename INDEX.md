# Индекс LeatherCAD

[Карта проекта](КАРТА_ПРОЕКТА.md) · [Руководство пользователя](README.md)

## Текущая архитектура

| Раздел | Где искать |
|---|---|
| Главный экран, кнопки и список проектов | [app.component.html:4](frontend/src/app/app.component.html#L4) |
| Оформление главного экрана и настроек | [styles.css:59](frontend/src/styles.css#L59) |
| Возврат на главный экран | [goHome](frontend/src/app/app.component.ts#L102) |
| Загрузка и открытие недавнего проекта | [loadRecents](frontend/src/app/app.component.ts#L95), [openRecent](frontend/src/app/app.component.ts#L116) |
| Создание (холст 30 × 20 см по умолчанию), открытие и сохранение | [showDialog](frontend/src/app/app.component.ts#L181), [applyDimensions](frontend/src/app/app.component.ts#L189), [requestOpen](frontend/src/app/app.component.ts#L239), [save](frontend/src/app/app.component.ts#L277) |
| Хранение недавних путей | [loadRecent](frontend/desktop/main.cjs#L24), [rememberProject](frontend/desktop/main.cjs#L36) |
| Системные диалоги и IPC | [registerFileCommands](frontend/desktop/main.cjs#L54), [preload.cjs](frontend/desktop/preload.cjs), [desktop-bridge.ts](frontend/src/app/desktop-bridge.ts) |
| Развёрнутое окно при запуске | [createWindow](frontend/desktop/main.cjs#L104) |
| Значок окна, EXE и favicon | [LeatherCAD-app.ico](LeatherCAD-app.ico), [синхронизация](frontend/sync-icon.cjs), [HTML](frontend/src/index.html), [настройки сборки](frontend/package.json), [окно Electron](frontend/desktop/main.cjs) |
| Предупреждение при закрытии | [app.component.ts](frontend/src/app/app.component.ts), [app.component.html](frontend/src/app/app.component.html), [main.cjs](frontend/desktop/main.cjs) |
| Состояние редактора | [editor-store.ts](editor/editor-store.ts), [интерфейс реактивности](editor/reactivity.ts), [адаптер Angular](frontend/src/app/editor-store.ts) |
| Холст, масштаб и линейки | [cad-canvas.ts](frontend/src/app/cad-canvas.ts), [cad-viewport.ts](frontend/src/app/cad-viewport.ts) |
| Вершины поверх направляющих, заливка и круглый маркер привязки | [отрисовка ручек](frontend/src/app/cad-canvas.ts#L561), [drawVertexMarker](frontend/src/app/cad-canvas.ts#L571), [drawLinePreview](frontend/src/app/cad-canvas.ts#L590) |
| Переключатель сетки | [панель](frontend/src/app/app.component.html#L124), [отрисовка сетки](frontend/src/app/canvas-rulers.ts#L57), [настройки](frontend/src/app/app.component.ts#L80) |
| Физическая шкала и ширина обводки | [units.ts](core/units.ts) |
| Геометрия и формат проекта | [geometry.ts](core/geometry.ts), [document-codec.ts](core/document-codec.ts) |
| Общий цвет (#646464 по умолчанию) и стиль направляющих | [guideAppearance](core/document.ts#L37), [selectedGuideColor](core/document.ts#L41), [setGuideLayerColor](editor/editor-store.ts#L775), [setGuideLayerStyle](editor/editor-store.ts#L784), [drawGuides](frontend/src/app/cad-canvas.ts#L613), [панель параметров](frontend/src/app/app.component.html#L127) |
| Положение обводки | `strokePlacement` в [geometry.ts](core/geometry.ts), отрисовка в [cad-canvas.ts](frontend/src/app/cad-canvas.ts) |
| Чёрный цвет новых фигур по умолчанию и изменение цвета | [newShape](core/document.ts#L85), [Поля цвета](frontend/src/app/app.component.html), [setSelectedColor](editor/editor-store.ts) |
| Слои и панели редактора | [layers.ts](core/layers.ts), [editor-store.ts](editor/editor-store.ts), [app.component.html](frontend/src/app/app.component.html) |
| Переименование слоёв | [renameLayer](editor/editor-store.ts), [поля панели](frontend/src/app/app.component.html), [формат проекта](core/document-codec.ts) |
| Перемещение слоёв | [reorderLayers](core/layers.ts#L40), [moveLayer](editor/editor-store.ts#L748), [startLayerDrag](frontend/src/app/app.component.ts#L310) |
| Направляющие из линеек, привязка и сохранение | [boundaryLimits](core/guides.ts#L6), [snapGuide](core/guides.ts#L42), [startGuide](frontend/src/app/cad-canvas.ts#L144), [setGuide](editor/editor-store.ts#L803), [document-codec.ts](core/document-codec.ts), [guides-contract.cjs](frontend/contracts/guides-contract.cjs) |
| Верхний слой направляющих: выбор, скрытие, блокировка и Delete | [selectGuide](editor/editor-store.ts#L767), [toggleGuideLayer](editor/editor-store.ts#L793), [deleteSelected](editor/editor-store.ts#L713), [drawGuides](frontend/src/app/cad-canvas.ts#L613), [панель слоёв](frontend/src/app/app.component.html#L272) |
| Одиночный выбор только по контуру с допуском 8 px | [outlinePickDistance](core/geometry.ts#L197), [hitOutlineIndex](core/geometry.ts#L214), [ellipseBoundaryDistance](core/geometry.ts#L145), [hit](editor/editor-store.ts#L163) |
| Множественный выбор фигур Shift+ЛКМ | [toggleObjectSelection](editor/editor-store.ts#L660), [toggleLayerSelection](core/marquee.ts#L98), [pointerDown](editor/editor-store.ts#L292) |
| Выделение рамкой, групповое перемещение и удаление | [marqueeLayerIds](core/marquee.ts#L84), [selectMarquee](editor/editor-store.ts#L674), [deleteMarqueeSelection](editor/editor-store.ts#L688), [drawMarquee](frontend/src/app/cad-canvas.ts#L602), [marquee-contract.cjs](frontend/contracts/marquee-contract.cjs) |
| Ctrl+Z в любой раскладке | [isUndoShortcut](frontend/src/app/shortcuts.ts#L4), [keyboard](frontend/src/app/app.component.ts#L134), [shortcuts-contract.cjs](frontend/contracts/shortcuts-contract.cjs) |
| Размеры шаблонов в меню | [templateDimensionsMm](core/document.ts#L76), [app.component.html](frontend/src/app/app.component.html) |
| Размеры фигур и радиус в мм (скругление 10 мм, ввод без Enter) | [поле радиуса](frontend/src/app/app.component.html#L154), [updateNumber](frontend/src/app/app.component.ts#L402), [millimetresToCentimetres](core/document.ts#L72), [displayMillimetres](core/document.ts#L74), [updateSize](frontend/src/app/app.component.ts#L418), [форма параметров](frontend/src/app/app.component.html) |
| Выделение вершин: ЛКМ, Shift и двухступенчатое снятие | [nearestVertexIndex](core/polygon.ts#L115), [vertexSelectionAfterClick](core/polygon.ts#L125), [shouldClearVertexSelection](editor/editor-store.ts#L176), [pointerDown](editor/editor-store.ts#L292), [отрисовка ручек](frontend/src/app/cad-canvas.ts#L561) |
| Контекстное меню: групповое удаление, отрезок и радиусы в порядке выбора; добавление двойным кликом по ребру | [rectangleAsPolygon](core/geometry.ts#L44), [removeShapeVertices](core/geometry.ts#L57), [selectedVertexRadii](core/geometry.ts#L106), [dependentContourIds](core/geometry.ts#L89), [commitVertexShapeChange](editor/editor-store.ts#L455), [vertexFilletRadius](core/geometry.ts#L31), [shapeContextTarget](editor/editor-store.ts#L396), [applyShapeContext](editor/editor-store.ts#L416), [openContextMenu](frontend/src/app/cad-canvas.ts#L442), [addVertex](editor/editor-store.ts#L433), [insertPolygonVertex](core/polygon.ts#L132), [validPolygon](core/polygon.ts#L64), [paintPolygon](frontend/src/app/cad-canvas.ts#L638), [offsetPolygon](core/polygon.ts#L143), [polygon-contract.cjs](frontend/contracts/polygon-contract.cjs) |
| Виртуальные оси при перемещении вершины (без дополнительного маркера) | [snapPolygonVertex](core/polygon.ts#L81), [pointerMove](editor/editor-store.ts#L495), [drawLineAlignment](frontend/src/app/cad-canvas.ts#L576) |
| Привязка вершин и пересечений направляющих (12 экранных px) | [snapPointToGuides](core/guides.ts#L71), [snapTranslationToGuides](core/guides.ts#L81), [hasSelectedVertex](editor/editor-store.ts#L200) |
| Непрерывный отрезок (ломаная) | [finishLineSegment](editor/editor-store.ts#L251), [hoverLine](editor/editor-store.ts#L224), [paintPolyline](frontend/src/app/cad-canvas.ts#L665), [polyline.ts](core/polyline.ts), [polyline-contract.cjs](frontend/contracts/polyline-contract.cjs) |
| Совпадающие узлы ломаной | [snapPolylineVertex](core/polyline.ts#L29), [movePolylineVertex](core/polyline.ts#L41), [uniquePolylineVertices](core/polyline.ts#L37) |
| Ctrl-дублирование и точное смещение направляющих | [startGuide](frontend/src/app/cad-canvas.ts#L144), [showGuideOffset](frontend/src/app/cad-canvas.ts#L232), [editGuideOffset](frontend/src/app/cad-canvas.ts#L248), [guideOffsetPosition](core/guides.ts#L96), [commitGuideDuplicate](frontend/src/app/cad-canvas.ts#L303) |
| Источник копии, двойной клик/перетаскивание и ввод смещения | [doubleClick](frontend/src/app/cad-canvas.ts#L378), [moveGuide](frontend/src/app/cad-canvas.ts#L165), [guideReference](core/guides.ts#L104), [duplicateGuideAt](core/guides.ts#L109), [moveGuideAt](core/guides.ts#L118), [refreshSelectedGuideOffset](frontend/src/app/cad-canvas.ts#L211), [duplicateGuide](editor/editor-store.ts#L826), [editGuideOffset](editor/editor-store.ts#L836), [finishGuideOffsetEdit](editor/editor-store.ts#L844) |
| Поле смещения следует за курсором | [followGuideOffset](frontend/src/app/cad-canvas.ts#L197), [positionGuideBox](frontend/src/app/cad-canvas.ts#L187) |
| Цельные замкнутые контуры (обводка нового многоугольника внутрь) | [closedPolylineVertices](core/polyline.ts#L50), [finishLineSegment](editor/editor-store.ts#L251), [endGesture](editor/editor-store.ts#L573), [paintPolygon](frontend/src/app/cad-canvas.ts#L638), [document-codec.ts](core/document-codec.ts) |
| Привязка при построении прямоугольника и окружности | [snapDrawingPoint](core/guides.ts#L126), [snapCircleEnd](core/guides.ts#L133), [hoverShape](editor/editor-store.ts#L230), [pointerMove](editor/editor-store.ts#L495) |
| Скругление углов многоугольника | [fitPolygonRadii](core/polygon-fillet.ts#L19), [roundedPolygonCorners](core/polygon-fillet.ts#L42), [roundedPolygonLength](core/polygon-fillet.ts#L61), [roundedPolygonDistance](core/polygon-fillet.ts#L66), [offsetPolygonRadii](core/polygon-fillet.ts#L117), [insertRoundedPolygonVertex](core/polygon-fillet.ts#L121), [paintPolygon](frontend/src/app/cad-canvas.ts#L638) |
| Круг по диагонали и эллипс с Shift | [snapCircleEnd](core/guides.ts#L133), [ellipseDragBounds](core/guides.ts#L156), [ellipseModifier](frontend/src/app/cad-canvas.ts#L412), [isEllipse](core/document.ts#L61), [updateSize](frontend/src/app/app.component.ts#L418) |
| Виртуальная ортогональная привязка отрезка | [snapLineEndpoint](core/polyline.ts#L58), [linePoint](editor/editor-store.ts#L211), [drawLineAlignment](frontend/src/app/cad-canvas.ts#L576) |
| Отмена Esc без смены инструмента | [cancelCurrentAction](editor/editor-store.ts#L132), [cancelInteraction](frontend/src/app/cad-canvas.ts#L470), [keyboard](frontend/src/app/app.component.ts#L134), [releaseToolFocus](frontend/src/app/app.component.ts#L173) |
| Направленные синяя и красная рамки | [isCrossingMarquee](core/marquee.ts#L8), [shapeIntersectsMarquee](core/marquee.ts#L43), [arcIntersectsMarquee](core/marquee.ts#L24), [marqueeLayerIds](core/marquee.ts#L84), [drawMarquee](frontend/src/app/cad-canvas.ts#L602) |
| Приоритет фигур над направляющими при выборе | [hasSelectableShape](editor/editor-store.ts#L196), [guideHasPriority](core/guides.ts#L56), [down](frontend/src/app/cad-canvas.ts#L345), [drawGuides](frontend/src/app/cad-canvas.ts#L613) |
| Проверки контрактов и границ архитектуры | [frontend/contracts](frontend/contracts/), [editor-contract.cjs](frontend/contracts/editor-contract.cjs), [tsconfig.contracts.json](frontend/tsconfig.contracts.json) |
| Сборка portable без дубликатов Angular; лицензии в ASAR | [build_portable_web.ps1](build_portable_web.ps1), [package.json](frontend/package.json) |
| Проверка среды portable | [portable-runtime.cjs](frontend/portable-runtime.cjs), [portable-runtime.json](portable-runtime.json) |
