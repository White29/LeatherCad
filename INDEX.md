# Индекс LeatherCad

[Карта проекта](КАРТА_ПРОЕКТА.md) · [Руководство пользователя](README.md)

## Навигация по коду

| Раздел | Где искать |
|---|---|
| Темы, шаблоны, пути данных | [main.py:10](main.py#L10) |
| Создание шаблонов | [make_template](main.py#L28) |
| Радиусы и граница прямоугольника | [fit_corner_radii](main.py#L40), [rounded_rectangle_path](main.py#L48) |
| Смещение и длина контура | [offset_shape](main.py#L67), [contour_length_cm](main.py#L107) |
| Состояние приложения | [App.__init__](main.py#L127) |
| История и отмена | [snapshot](main.py#L180), [record_undo](main.py#L192), [undo](main.py#L214) |
| Окно и тема | [toggle_fullscreen](main.py#L242), [set_theme](main.py#L310) |
| Интерфейс и инструменты | [render](main.py#L332), [select_tool](main.py#L455) |
| Свойства выбранной фигуры | [show_properties](main.py#L485), [live_property_changed](main.py#L752) |
| Связь существующего контура | [start_existing_link](main.py#L661), [link_existing_contour](main.py#L669) |
| Масштаб и координаты | [mouse_wheel](main.py#L829), [to_model](main.py#L841) |
| Ручки и изменение размеров | [shape_handles](main.py#L860), [resize_drag](main.py#L894) |
| Скругление углов | [fillet_corner](main.py#L940) |
| Создание и пересчёт контуров | [create_contour](main.py#L1013), [recalculate_contours](main.py#L1042) |
| Статистика и отрисовка | [update_stats](main.py#L1075), [draw_canvas](main.py#L1088) |
| Выбор и события мыши | [hit_object](main.py#L1170), [pointer_down](main.py#L1226), [pointer_move](main.py#L1267), [pointer_up](main.py#L1291) |
| Удаление и размер холста | [delete_selected](main.py#L1308), [ask_dimensions](main.py#L1325) |
| Создание, сохранение, открытие | [new](main.py#L1367), [save](main.py#L1385), [open_file](main.py#L1400) |
| Точка входа Python | [main.py:1482](main.py#L1482) |
| Запуск EXE | [Portable](launcher.cs), [один файл](single_file_launcher.cs) |

Ссылки на строки ведут к текущему расположению кода; при изменении файла ориентируйтесь также на имена функций.
