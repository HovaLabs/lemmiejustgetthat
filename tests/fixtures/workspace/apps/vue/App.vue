<script setup>
import {ref} from 'vue'
const menu = ref('Dinner')
</script>
<template>
  <h1>Our kitchen</h1>
  <button @click="menu='Lunch'">{{menu}}</button>
</template>
<style scoped>
h1 {color: tomato}
</style>
