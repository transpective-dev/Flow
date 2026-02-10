<script setup lang="ts">
    import { ref, onMounted } from 'vue';

    const metrics = ref({
        time: '',
        cpu: '',
        ram: ''
    });

    onMounted(() => {

        // listen msg post from provider
        window.addEventListener('message', (event) => {

            // dont forget to unpack payloads from data
            const message = event.data;
            
            if (message.type === 'metrics') {
                metrics.value = message.payload;
            }
        });
    });

</script>

<template>
    <div class="container">
        <h1>Flow Monitor</h1>
        <div class="card">
            <p>CPU Core: {{ metrics.cpu }}</p>
            <p>RAM Usage: {{ metrics.ram }}</p>
            <hr />
            <p>Last Duration: <strong>{{ metrics.time }}</strong></p>
        </div>
    </div>
</template>

<style scoped>

</style>