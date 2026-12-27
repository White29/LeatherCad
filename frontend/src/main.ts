import {bootstrapApplication} from '@angular/platform-browser';
import {AppComponent} from './app/app.component';

bootstrapApplication(AppComponent).catch(error=>console.error('Не удалось запустить LeatherCad',error));
