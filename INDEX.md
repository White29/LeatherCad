# Индекс LeatherCAD

[Карта проекта](КАРТА_ПРОЕКТА.md) · [Руководство пользователя](README.md)

## Angular и Electron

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
| Состояние редактора | [editor-store.ts](frontend/src/app/editor-store.ts) |
| Холст, масштаб и линейки | [cad-canvas.ts](frontend/src/app/cad-canvas.ts), [cad-viewport.ts](frontend/src/app/cad-viewport.ts) |
| Вершины поверх направляющих, заливка и круглый маркер привязки | [отрисовка ручек](frontend/src/app/cad-canvas.ts#L561), [drawVertexMarker](frontend/src/app/cad-canvas.ts#L571), [drawLinePreview](frontend/src/app/cad-canvas.ts#L590) |
| Переключатель сетки | [панель](frontend/src/app/app.component.html#L124), [отрисовка сетки](frontend/src/app/canvas-rulers.ts#L57), [настройки](frontend/src/app/app.component.ts#L80) |
| Геометрия и формат проекта | [geometry.ts](frontend/src/app/geometry.ts), [document-codec.ts](frontend/src/app/document-codec.ts) |
| Общий цвет (#646464 по умолчанию) и стиль направляющих | [guideAppearance](frontend/src/app/document.ts#L37), [selectedGuideColor](frontend/src/app/document.ts#L41), [setGuideLayerColor](frontend/src/app/editor-store.ts#L755), [setGuideLayerStyle](frontend/src/app/editor-store.ts#L764), [drawGuides](frontend/src/app/cad-canvas.ts#L613), [панель параметров](frontend/src/app/app.component.html#L127) |
| Положение обводки | `strokePlacement` в [geometry.ts](frontend/src/app/geometry.ts), отрисовка в [cad-canvas.ts](frontend/src/app/cad-canvas.ts) |
| Чёрный цвет новых фигур по умолчанию и изменение цвета | [newShape](frontend/src/app/document.ts#L85), [Поля цвета](frontend/src/app/app.component.html), [setSelectedColor](frontend/src/app/editor-store.ts) |
| Слои и панели редактора | [layers.ts](frontend/src/app/layers.ts), [editor-store.ts](frontend/src/app/editor-store.ts), [app.component.html](frontend/src/app/app.component.html) |
| Переименование слоёв | [renameLayer](frontend/src/app/editor-store.ts), [поля панели](frontend/src/app/app.component.html), [формат проекта](frontend/src/app/document-codec.ts) |
| Перемещение слоёв | [reorderLayers](frontend/src/app/layers.ts#L40), [moveLayer](frontend/src/app/editor-store.ts#L728), [startLayerDrag](frontend/src/app/app.component.ts#L310) |
| Направляющие из линеек, привязка и сохранение | [boundaryLimits](frontend/src/app/guides.ts#L6), [snapGuide](frontend/src/app/guides.ts#L42), [startGuide](frontend/src/app/cad-canvas.ts#L144), [setGuide](frontend/src/app/editor-store.ts#L783), [document-codec.ts](frontend/src/app/document-codec.ts), [guides-contract.cjs](frontend/contracts/guides-contract.cjs) |
| Верхний слой направляющих: выбор, скрытие, блокировка и Delete | [selectGuide](frontend/src/app/editor-store.ts#L747), [toggleGuideLayer](frontend/src/app/editor-store.ts#L773), [deleteSelected](frontend/src/app/editor-store.ts#L693), [drawGuides](frontend/src/app/cad-canvas.ts#L613), [панель слоёв](frontend/src/app/app.component.html#L272) |
| Одиночный выбор только по контуру с допуском 8 px | [outlinePickDistance](frontend/src/app/geometry.ts#L197), [hitOutlineIndex](frontend/src/app/geometry.ts#L214), [ellipseBoundaryDistance](frontend/src/app/geometry.ts#L145), [hit](frontend/src/app/editor-store.ts#L163) |
| Выделение рамкой, групповое перемещение и удаление | [marqueeLayerIds](frontend/src/app/marquee.ts#L84), [selectMarquee](frontend/src/app/editor-store.ts#L654), [deleteMarqueeSelection](frontend/src/app/editor-store.ts#L668), [drawMarquee](frontend/src/app/cad-canvas.ts#L602), [marquee-contract.cjs](frontend/contracts/marquee-contract.cjs) |
| Ctrl+Z в любой раскладке | [isUndoShortcut](frontend/src/app/shortcuts.ts#L4), [keyboard](frontend/src/app/app.component.ts#L134), [shortcuts-contract.cjs](frontend/contracts/shortcuts-contract.cjs) |
| Размеры шаблонов в меню | [templateDimensionsMm](frontend/src/app/document.ts#L76), [app.component.html](frontend/src/app/app.component.html) |
| Размеры фигур и радиус в мм (скругление 10 мм, ввод без Enter) | [поле радиуса](frontend/src/app/app.component.html#L154), [updateNumber](frontend/src/app/app.component.ts#L402), [millimetresToCentimetres](frontend/src/app/document.ts#L72), [displayMillimetres](frontend/src/app/document.ts#L74), [updateSize](frontend/src/app/app.component.ts#L418), [форма параметров](frontend/src/app/app.component.html) |
| Выделение вершин: ЛКМ, Shift и двухступенчатое снятие | [nearestVertexIndex](frontend/src/app/polygon.ts#L115), [vertexSelectionAfterClick](frontend/src/app/polygon.ts#L125), [shouldClearVertexSelection](frontend/src/app/editor-store.ts#L176), [pointerDown](frontend/src/app/editor-store.ts#L292), [отрисовка ручек](frontend/src/app/cad-canvas.ts#L561) |
| Контекстное меню: групповое удаление, отрезок и радиусы в порядке выбора; добавление двойным кликом по ребру | [rectangleAsPolygon](frontend/src/app/geometry.ts#L44), [removeShapeVertices](frontend/src/app/geometry.ts#L57), [selectedVertexRadii](frontend/src/app/geometry.ts#L106), [dependentContourIds](frontend/src/app/geometry.ts#L89), [commitVertexShapeChange](frontend/src/app/editor-store.ts#L449), [vertexFilletRadius](frontend/src/app/geometry.ts#L31), [shapeContextTarget](frontend/src/app/editor-store.ts#L390), [applyShapeContext](frontend/src/app/editor-store.ts#L410), [openContextMenu](frontend/src/app/cad-canvas.ts#L442), [addVertex](frontend/src/app/editor-store.ts#L427), [insertPolygonVertex](frontend/src/app/polygon.ts#L132), [validPolygon](frontend/src/app/polygon.ts#L64), [paintPolygon](frontend/src/app/cad-canvas.ts#L638), [offsetPolygon](frontend/src/app/polygon.ts#L143), [polygon-contract.cjs](frontend/contracts/polygon-contract.cjs) |
| Виртуальные оси при перемещении вершины (без дополнительного маркера) | [snapPolygonVertex](frontend/src/app/polygon.ts#L81), [pointerMove](frontend/src/app/editor-store.ts#L489), [drawLineAlignment](frontend/src/app/cad-canvas.ts#L576) |
| Привязка вершин и пересечений направляющих (12 экранных px) | [snapPointToGuides](frontend/src/app/guides.ts#L71), [snapTranslationToGuides](frontend/src/app/guides.ts#L81), [hasSelectedVertex](frontend/src/app/editor-store.ts#L200) |
| Непрерывный отрезок (ломаная) | [finishLineSegment](frontend/src/app/editor-store.ts#L251), [hoverLine](frontend/src/app/editor-store.ts#L224), [paintPolyline](frontend/src/app/cad-canvas.ts#L665), [polyline.ts](frontend/src/app/polyline.ts), [polyline-contract.cjs](frontend/contracts/polyline-contract.cjs) |
| Совпадающие узлы ломаной | [snapPolylineVertex](frontend/src/app/polyline.ts#L29), [movePolylineVertex](frontend/src/app/polyline.ts#L41), [uniquePolylineVertices](frontend/src/app/polyline.ts#L37) |
| Ctrl-дублирование и точное смещение направляющих | [startGuide](frontend/src/app/cad-canvas.ts#L144), [showGuideOffset](frontend/src/app/cad-canvas.ts#L232), [editGuideOffset](frontend/src/app/cad-canvas.ts#L248), [guideOffsetPosition](frontend/src/app/guides.ts#L96), [commitGuideDuplicate](frontend/src/app/cad-canvas.ts#L303) |
| Источник копии, двойной клик/перетаскивание и ввод смещения | [doubleClick](frontend/src/app/cad-canvas.ts#L378), [moveGuide](frontend/src/app/cad-canvas.ts#L165), [guideReference](frontend/src/app/guides.ts#L104), [duplicateGuideAt](frontend/src/app/guides.ts#L109), [moveGuideAt](frontend/src/app/guides.ts#L118), [refreshSelectedGuideOffset](frontend/src/app/cad-canvas.ts#L211), [duplicateGuide](frontend/src/app/editor-store.ts#L806), [editGuideOffset](frontend/src/app/editor-store.ts#L816), [finishGuideOffsetEdit](frontend/src/app/editor-store.ts#L824) |
| Поле смещения следует за курсором | [followGuideOffset](frontend/src/app/cad-canvas.ts#L197), [positionGuideBox](frontend/src/app/cad-canvas.ts#L187) |
| Цельные замкнутые контуры (обводка нового многоугольника внутрь) | [closedPolylineVertices](frontend/src/app/polyline.ts#L50), [finishLineSegment](frontend/src/app/editor-store.ts#L251), [endGesture](frontend/src/app/editor-store.ts#L567), [paintPolygon](frontend/src/app/cad-canvas.ts#L638), [document-codec.ts](frontend/src/app/document-codec.ts) |
| Привязка при построении прямоугольника и окружности | [snapDrawingPoint](frontend/src/app/guides.ts#L126), [snapCircleEnd](frontend/src/app/guides.ts#L133), [hoverShape](frontend/src/app/editor-store.ts#L230), [pointerMove](frontend/src/app/editor-store.ts#L489) |
| Скругление углов многоугольника | [fitPolygonRadii](frontend/src/app/polygon-fillet.ts#L19), [roundedPolygonCorners](frontend/src/app/polygon-fillet.ts#L42), [roundedPolygonLength](frontend/src/app/polygon-fillet.ts#L61), [roundedPolygonDistance](frontend/src/app/polygon-fillet.ts#L66), [offsetPolygonRadii](frontend/src/app/polygon-fillet.ts#L117), [insertRoundedPolygonVertex](frontend/src/app/polygon-fillet.ts#L121), [paintPolygon](frontend/src/app/cad-canvas.ts#L638) |
| Круг по диагонали и эллипс с Shift | [snapCircleEnd](frontend/src/app/guides.ts#L133), [ellipseDragBounds](frontend/src/app/guides.ts#L156), [ellipseModifier](frontend/src/app/cad-canvas.ts#L412), [isEllipse](frontend/src/app/document.ts#L61), [updateSize](frontend/src/app/app.component.ts#L418) |
| Виртуальная ортогональная привязка отрезка | [snapLineEndpoint](frontend/src/app/polyline.ts#L58), [linePoint](frontend/src/app/editor-store.ts#L211), [drawLineAlignment](frontend/src/app/cad-canvas.ts#L576) |
| Отмена Esc без смены инструмента | [cancelCurrentAction](frontend/src/app/editor-store.ts#L132), [cancelInteraction](frontend/src/app/cad-canvas.ts#L470), [keyboard](frontend/src/app/app.component.ts#L134), [releaseToolFocus](frontend/src/app/app.component.ts#L173) |
| Направленные синяя и красная рамки | [isCrossingMarquee](frontend/src/app/marquee.ts#L8), [shapeIntersectsMarquee](frontend/src/app/marquee.ts#L43), [arcIntersectsMarquee](frontend/src/app/marquee.ts#L24), [marqueeLayerIds](frontend/src/app/marquee.ts#L84), [drawMarquee](frontend/src/app/cad-canvas.ts#L602) |
| Приоритет фигур над направляющими при выборе | [hasSelectableShape](frontend/src/app/editor-store.ts#L196), [guideHasPriority](frontend/src/app/guides.ts#L56), [down](frontend/src/app/cad-canvas.ts#L345), [drawGuides](frontend/src/app/cad-canvas.ts#L613) |
| Проверки контрактов | [frontend/contracts](frontend/contracts/) |
| Сборка portable | [build_portable_web.ps1](build_portable_web.ps1), [build_portable.py](build_portable.py) |
| Проверка среды portable | [portable-runtime.cjs](frontend/portable-runtime.cjs), [portable-runtime.json](portable-runtime.json) |

## Исходная версия Python и Tkinter

## Навигация по коду

| Раздел | Где искать |
|---|---|
| Темы, шаблоны, плотность и пути данных | [main.py:10](main.py#L10) |
| Создание шаблонов | [make_template](main.py#L31) |
| Радиусы и граница прямоугольника | [fit_corner_radii](main.py#L43), [rounded_rectangle_path](main.py#L51) |
| Смещение и длина контура | [offset_shape](main.py#L70), [contour_length_cm](main.py#L110) |
| Состояние приложения | [App.__init__](main.py#L130) |
| Модель слоёв и создание объектов | [normalize_layers](main.py#L209), [add_shape](main.py#L224), [shape_visible](main.py#L231) |
| Проверки блокировки и связей | [layer_editable](main.py#L235), [has_locked_dependents](main.py#L238), [geometry_editable](main.py#L257) |
| История и отмена | [undo_shortcut](main.py#L198), [snapshot](main.py#L268), [record_undo](main.py#L280), [undo](main.py#L302) |
| Значок и панель задач | [LeatherCAD-app.ico](LeatherCAD-app.ico), [configure_windows_app_id](main.py#L1793) |
| Окно и тема | [toggle_fullscreen](main.py#L327), [set_theme](main.py#L395) |
| Интерфейс и инструменты | [render](main.py#L417), [select_tool](main.py#L741) |
| Обновление интерфейса без пересоздания полотна | [refresh_editor](main.py#L697), [update_properties_scroll](main.py#L709) |
| Правая панель слоёв | [build_layers_panel](main.py#L553), [refresh_layers](main.py#L592), [select_layer](main.py#L668), [toggle_layer](main.py#L679) |
| Свойства выбранной фигуры | [show_properties](main.py#L771), [live_property_changed](main.py#L1054) |
| Связь существующего контура | [start_existing_link](main.py#L963), [link_existing_contour](main.py#L971) |
| Масштаб и координаты | [canvas_geometry](main.py#L752), [mouse_wheel](main.py#L1133), [to_model](main.py#L1145) |
| Ручки и изменение размеров | [shape_handles](main.py#L1164), [resize_drag](main.py#L1199) |
| Скругление углов | [fillet_corner](main.py#L1245) |
| Создание и пересчёт контуров | [create_contour](main.py#L1318), [recalculate_contours](main.py#L1346) |
| Статистика и отрисовка | [update_stats](main.py#L1379), [draw_canvas](main.py#L1392) |
| Выбор и события мыши | [hit_object](main.py#L1466), [pointer_down](main.py#L1522), [pointer_move](main.py#L1562), [pointer_up](main.py#L1587) |
| Удаление и размер холста | [delete_selected](main.py#L1604), [ask_dimensions](main.py#L1622) |
| Создание, сохранение, открытие | [new](main.py#L1664), [save](main.py#L1682), [open_file](main.py#L1698) |
| Точка входа Python | [main.py:1804](main.py#L1804) |
| Сборка компактного portable ZIP | [include_runtime_file](build_portable.py#L22), [stdlib_zip](build_portable.py#L44), [smoke_test](build_portable.py#L61), [build](build_portable.py#L155) |
| Запуск EXE | [Portable](launcher.cs), [один файл (legacy)](single_file_launcher.cs) |
| Последняя рабочая сборка | [LeatherCad-portable](LeatherCad-portable/), правила публикации в [.gitignore](.gitignore) |

Ссылки на строки ведут к текущему расположению кода; при изменении файла ориентируйтесь также на имена функций. Перед началом работы прочитайте карту проекта и индекс, после изменения кода обновите описание поведения, новые функции и номера строк здесь.
