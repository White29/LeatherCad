# Индекс LeatherCAD

[Карта проекта](КАРТА_ПРОЕКТА.md) · [Руководство пользователя](README.md)

## Angular и Electron

| Раздел | Где искать |
|---|---|
| Главный экран, кнопки и список проектов | [app.component.html:4](frontend/src/app/app.component.html#L4) |
| Оформление главного экрана и настроек | [styles.css:59](frontend/src/styles.css#L59) |
| Возврат на главный экран | [goHome](frontend/src/app/app.component.ts#L54) |
| Загрузка и открытие недавнего проекта | [loadRecents](frontend/src/app/app.component.ts#L49), [openRecent](frontend/src/app/app.component.ts#L68) |
| Создание, открытие и сохранение | [applyDimensions](frontend/src/app/app.component.ts#L102), [requestOpen](frontend/src/app/app.component.ts#L121), [save](frontend/src/app/app.component.ts#L157) |
| Хранение недавних путей | [loadRecent](frontend/desktop/main.cjs#L22), [rememberProject](frontend/desktop/main.cjs#L34) |
| Системные диалоги и IPC | [registerFileCommands](frontend/desktop/main.cjs#L52), [preload.cjs](frontend/desktop/preload.cjs), [desktop-bridge.ts](frontend/src/app/desktop-bridge.ts) |
| Развёрнутое окно при запуске | [createWindow](frontend/desktop/main.cjs#L97) |
| Значок окна, EXE и favicon | [LeatherCad.ico](LeatherCad.ico), [синхронизация](frontend/sync-icon.cjs), [HTML](frontend/src/index.html), [настройки сборки](frontend/package.json), [окно Electron](frontend/desktop/main.cjs) |
| Предупреждение при закрытии | [app.component.ts](frontend/src/app/app.component.ts), [app.component.html](frontend/src/app/app.component.html), [main.cjs](frontend/desktop/main.cjs) |
| Состояние редактора | [editor-store.ts](frontend/src/app/editor-store.ts) |
| Холст, масштаб и линейки | [cad-canvas.ts](frontend/src/app/cad-canvas.ts), [cad-viewport.ts](frontend/src/app/cad-viewport.ts) |
| Заливка точек скругления | [отрисовка ручек](frontend/src/app/cad-canvas.ts#L143) |
| Переключатель сетки | [панель](frontend/src/app/app.component.html#L70), [отрисовка сетки](frontend/src/app/canvas-rulers.ts#L57), [настройки](frontend/src/app/app.component.ts#L35) |
| Геометрия и формат проекта | [geometry.ts](frontend/src/app/geometry.ts), [document-codec.ts](frontend/src/app/document-codec.ts) |
| Положение обводки | `strokePlacement` в [geometry.ts](frontend/src/app/geometry.ts), отрисовка в [cad-canvas.ts](frontend/src/app/cad-canvas.ts) |
| Слои и панели редактора | [layers.ts](frontend/src/app/layers.ts), [editor-store.ts](frontend/src/app/editor-store.ts), [app.component.html](frontend/src/app/app.component.html) |
| Проверки контрактов | [frontend/contracts](frontend/contracts/) |
| Сборка portable | [build_portable_web.ps1](build_portable_web.ps1), [build_portable.py](build_portable.py) |
| Проверка среды portable | [portable-runtime.cjs](frontend/portable-runtime.cjs), [portable-runtime.json](portable-runtime.json) |

## Исходная версия Python и Tkinter

## Навигация по коду

| Раздел | Где искать |
|---|---|
| Темы, шаблоны, плотность и пути данных | [main.py:10](main.py#L10) |
| Создание шаблонов | [make_template](main.py#L30) |
| Радиусы и граница прямоугольника | [fit_corner_radii](main.py#L42), [rounded_rectangle_path](main.py#L50) |
| Смещение и длина контура | [offset_shape](main.py#L69), [contour_length_cm](main.py#L109) |
| Состояние приложения | [App.__init__](main.py#L129) |
| Модель слоёв и создание объектов | [normalize_layers](main.py#L205), [add_shape](main.py#L220), [shape_visible](main.py#L227) |
| Проверки блокировки и связей | [layer_editable](main.py#L231), [has_locked_dependents](main.py#L234), [geometry_editable](main.py#L253) |
| История и отмена | [undo_shortcut](main.py#L194), [snapshot](main.py#L264), [record_undo](main.py#L276), [undo](main.py#L298) |
| Окно и тема | [toggle_fullscreen](main.py#L323), [set_theme](main.py#L391) |
| Интерфейс и инструменты | [render](main.py#L413), [select_tool](main.py#L737) |
| Обновление интерфейса без пересоздания полотна | [refresh_editor](main.py#L693), [update_properties_scroll](main.py#L705) |
| Правая панель слоёв | [build_layers_panel](main.py#L549), [refresh_layers](main.py#L588), [select_layer](main.py#L664), [toggle_layer](main.py#L675) |
| Свойства выбранной фигуры | [show_properties](main.py#L767), [live_property_changed](main.py#L1050) |
| Связь существующего контура | [start_existing_link](main.py#L959), [link_existing_contour](main.py#L967) |
| Масштаб и координаты | [canvas_geometry](main.py#L748), [mouse_wheel](main.py#L1129), [to_model](main.py#L1141) |
| Ручки и изменение размеров | [shape_handles](main.py#L1160), [resize_drag](main.py#L1195) |
| Скругление углов | [fillet_corner](main.py#L1241) |
| Создание и пересчёт контуров | [create_contour](main.py#L1314), [recalculate_contours](main.py#L1342) |
| Статистика и отрисовка | [update_stats](main.py#L1375), [draw_canvas](main.py#L1388) |
| Выбор и события мыши | [hit_object](main.py#L1462), [pointer_down](main.py#L1518), [pointer_move](main.py#L1558), [pointer_up](main.py#L1583) |
| Удаление и размер холста | [delete_selected](main.py#L1600), [ask_dimensions](main.py#L1618) |
| Создание, сохранение, открытие | [new](main.py#L1660), [save](main.py#L1678), [open_file](main.py#L1694) |
| Точка входа Python | [main.py:1789](main.py#L1789) |
| Сборка компактного portable ZIP | [include_runtime_file](build_portable.py#L22), [stdlib_zip](build_portable.py#L44), [smoke_test](build_portable.py#L61), [build](build_portable.py#L142) |
| Запуск EXE | [Portable](launcher.cs), [один файл (legacy)](single_file_launcher.cs) |
| Последняя рабочая сборка | [LeatherCad-portable](LeatherCad-portable/), правила публикации в [.gitignore](.gitignore) |

Ссылки на строки ведут к текущему расположению кода; при изменении файла ориентируйтесь также на имена функций. Перед началом работы прочитайте карту проекта и индекс, после изменения кода обновите описание поведения, новые функции и номера строк здесь.
