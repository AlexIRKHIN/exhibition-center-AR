INSERT INTO staff VALUES
 ('curator', crypt('museum-demo',gen_salt('bf')), 'CURATOR'),
 ('tech', crypt('stand-demo',gen_salt('bf')), 'TECHNICIAN');
INSERT INTO exhibition(title,opens,closes) VALUES
 ('Геометрия минералов', CURRENT_DATE - 30, CURRENT_DATE + 3650);
INSERT INTO exhibit(exhibition_id,inventory,title) VALUES
 (1,'М-001','Аметист'), (1,'М-002','Пирит'), (1,'М-003','Горный хрусталь');
INSERT INTO stand VALUES
 ('ST-01','Кристаллы','Минеральный зал','Сенсорный экран'),
 ('ST-02','Коллекция','Малый зал','Сенсорный экран');
INSERT INTO publication(exhibit_id,number,description,author,starts) VALUES
 (1,1,'Фиолетовая разновидность кварца. Поверните модель, чтобы рассмотреть шестигранную призму и грани у вершины кристалла.','curator',CURRENT_DATE - 1),
 (2,1,'Кристаллы пирита часто имеют форму куба. Металлический блеск и латунно-жёлтый цвет особенно заметны на плоских гранях.','curator',CURRENT_DATE - 1),
 (3,1,'Прозрачный кварц образует вытянутые призматические кристаллы. Название «горный хрусталь» относится к его бесцветной разновидности.','curator',CURRENT_DATE - 1);
INSERT INTO placement(stand_id,exhibit_id,display_order,starts) VALUES
 ('ST-01',1,1,CURRENT_DATE - 1), ('ST-01',2,2,CURRENT_DATE - 1),
 ('ST-02',1,1,CURRENT_DATE - 1), ('ST-02',3,2,CURRENT_DATE - 1);

INSERT INTO media_file(version_id,name,kind,url,size_bytes) VALUES
 (1,'amethyst.gltf','MODEL','/specimens/amethyst.gltf',13488),
 (1,'amethyst.jpg','IMAGE','/specimens/amethyst.jpg',19492),
 (2,'pyrite.gltf','MODEL','/specimens/pyrite.gltf',4272),
 (2,'pyrite.jpg','IMAGE','/specimens/pyrite.jpg',16825),
 (3,'quartz.gltf','MODEL','/specimens/quartz.gltf',13487),
 (3,'quartz.jpg','IMAGE','/specimens/quartz.jpg',18996);
