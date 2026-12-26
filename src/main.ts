import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './style.css'
import './ui/loading.css'

import { i18n } from '@mlightcad/cad-editor/locale'
import ElementPlus from 'element-plus'
import { createApp } from 'vue'

import App from './App.vue'

document.documentElement.classList.add('dark', 'ml-theme-dark')
createApp(App).use(ElementPlus).use(i18n).mount('#app')
