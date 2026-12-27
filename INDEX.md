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
| Значок окна, EXE и favicon | [LeatherCAD-app.ico](LeatherCAD-app.ico), [синхронизация](frontend/sync-icon.cjs), [HTML](frontend/src/index.html), [настройки сборки](frontend/package.json), [окно Electron](frontend/desktop/main.cjs) |
| Предупреждение при закрытии | [app.component.ts](frontend/src/app/app.component.ts), [app.component.html](frontend/src/app/app.component.html), [main.cjs](frontend/desktop/main.cjs) |
| Состояние редактора | [editor-store.ts](frontend/src/app/editor-store.ts) |
| Холст, масштаб и линейки | [cad-canvas.ts](frontend/src/app/cad-canvas.ts), [cad-viewport.ts](frontend/src/app/cad-viewport.ts) |
| Заливка точек скругления | [отрисовка ручек](frontend/src/app/cad-canvas.ts#L143) |
| Переключатель сетки | [панель](frontend/src/app/app.component.html#L70), [отрисовка сетки](frontend/src/app/canvas-rulers.ts#L57), [настройки](frontend/src/app/app.component.ts#L35) |
| Геометрия и формат проекта | [geometry.ts](frontend/src/app/geometry.ts), [document-codec.ts](frontend/src/app/document-codec.ts) |
| Положение обводки | `strokePlacement` в [geometry.ts](frontend/src/app/geometry.ts), отрисовка в [cad-canvas.ts](frontend/src/app/cad-canvas.ts) |
| Изменение цвета | [Поля цвета](frontend/src/app/app.component.html), [setSelectedColor](frontend/src/app/editor-store.ts) |
| Слои и панели редактора | [layers.ts](frontend/src/app/layers.ts), [editor-store.ts](frontend/src/app/editor-store.ts), [app.component.html](frontend/src/app/app.component.html) |
| Переименование слоёв | [renameLayer](frontend/src/app/editor-store.ts), [поля панели](frontend/src/app/app.component.html), [формат проекта](frontend/src/app/document-codec.ts) |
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
