//! Модели данных и структуры параметров подсистемы апскейлинга (AI Upscaling).

use serde::{Deserialize, Serialize};

/// Метаданные отдельного файла ONNX-модели в библиотеке
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelFileItem {
    /// Имя файла модели (например, `2x_AnimeJaNai_HD_V3.1_Balanced.onnx`)
    pub filename: String,
    /// Отображаемое читаемое наименование модели
    pub display_name: String,
    /// Размер файла в байтах
    pub size_bytes: u64,
    /// Назначенный номер слота фильтра инференса (от 1001 до 9999)
    pub slot: u32,
    /// Полный абсолютный путь к файлу модели
    pub full_path: String,
    /// Флаг наличия скомпилированного TensorRT .engine для 1080p разрешения
    pub has_engine_1080p: bool,
    /// Existing cache belongs to an old or unverified runtime/model/GPU context.
    pub engine_outdated: bool,
}

/// Настройки апскейлинга, передаваемые между фронтендом и бэкендом
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpscaleSettings {
    /// Режим работы: "off" (выключен) или "ai" (активен)
    pub mode: String,
    /// Активный слот фильтра для инференса (по умолчанию 1001)
    pub active_slot: u32,
    /// Выбранный движок инференса: "DirectML" или "TensorRT"
    pub backend: String,
    /// Выбранный файл модели для активного слота
    pub selected_model: String,
}

impl Default for UpscaleSettings {
    fn default() -> Self {
        Self {
            mode: "off".to_string(),
            active_slot: 1001,
            backend: "DirectML".to_string(),
            selected_model: String::new(),
        }
    }
}

/// Аппаратные характеристики обнаруженного графического адаптера (GPU)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuHardwareInfo {
    /// Полное наименование видеокарты (например, "NVIDIA GeForce RTX 5070 Ti")
    pub name: String,
    /// Производитель ("NVIDIA" | "AMD" | "Intel" | "Microsoft" | "Unknown")
    pub vendor: String,
    /// Идентификатор производителя (PCI Vendor ID, например 0x10DE)
    pub vendor_id: u32,
    /// Идентификатор графического чипа (Device ID)
    pub device_id: u32,
    /// Рекомендуемый движок апскейлинга ("TensorRT" для NVIDIA, "DirectML" для AMD/Intel)
    pub recommended_backend: String,
    /// Поддержка аппаратно-программного стека NVIDIA TensorRT
    pub supports_tensorrt: bool,
    /// Архитектура шейдерных блоков NVIDIA ("sm120", "sm89", "sm86", "sm80", "sm75", "ptx")
    pub sm_architecture: String,
    /// Объем выделенной видеопамяти (VRAM) в байтах
    pub vram_bytes: u64,
}

/// Полный статус подсистемы апскейлинга и доступных компонентов
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpscaleStatus {
    /// Поддерживается ли нативный фильтр инференса в libmpv-2.dll
    pub filter_supported: bool,
    /// Наличие бинарного моста инференса aji.dll
    pub aji_present: bool,
    /// Наличие полного набора библиотек DirectML (DirectML.dll, onnxruntime.dll, aji_dml.dll)
    pub directml_present: bool,
    /// Наличие полного набора библиотек NVIDIA TensorRT (aji_trt.dll, nvinfer_11.dll)
    pub tensorrt_present: bool,
    pub directml_update_required: bool,
    pub tensorrt_update_required: bool,
    pub player_update_required: bool,
    pub runtime_restart_required: bool,
    /// Количество обнаруженных ONNX моделей в папке models/onnx/
    pub models_count: usize,
    /// Путь к каталогу моделей
    pub models_dir: String,
    /// Список обнаруженных файлов моделей
    pub models: Vec<ModelFileItem>,
    /// Аппаратная информация об установленном видеоадаптере (GPU)
    pub gpu_info: GpuHardwareInfo,
}

/// Информация о прогрессе загрузки и распаковки движка инференса
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpscaleDownloadProgress {
    /// Наименование движка ("DirectML" или "TensorRT")
    pub engine: String,
    /// Описание текущего этапа (например, "Скачивание Microsoft.AI.DirectML (3/3)...")
    pub stage: String,
    /// Процент выполнения от 0.0 до 100.0
    pub percent: f64,
    /// Количество загруженных байт для текущего файла
    pub downloaded_bytes: u64,
    /// Общий размер текущего файла в байтах
    pub total_bytes: u64,
    /// Флаг завершения всех этапов установки
    pub is_finished: bool,
    /// Описание возникшей ошибки (если есть)
    pub error: Option<String>,
    /// The stage in a form the interface can translate; `stage` is the log text.
    #[serde(default)]
    pub step: Option<DownloadStep>,
}

/// One stage of an engine download, worded by the interface in its own language.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DownloadStep {
    /// `download`, `extract`, `reuse`, `done` or `failed`.
    pub action: String,
    /// `aji`, `onnxruntime`, `directml`, `trtRuntime`, `converter`, `trtBuilder`,
    /// or for `done` / `failed` the engine: `DirectML`, `TensorRT`.
    pub component: String,
    /// Position among the engine's downloads (1-based); 0 when not counted.
    pub index: u8,
    pub count: u8,
    /// GPU architecture of a TensorRT builder (`sm75`, `ptx`).
    pub arch: Option<String>,
    /// Graphics card name, on a finished TensorRT install.
    pub gpu: Option<String>,
}

impl DownloadStep {
    pub fn new(action: &str, component: &str, index: u8, count: u8) -> Self {
        Self {
            action: action.into(),
            component: component.into(),
            index,
            count,
            arch: None,
            gpu: None,
        }
    }

    pub fn arch(mut self, arch: &str) -> Self {
        self.arch = Some(arch.into());
        self
    }

    pub fn gpu(mut self, gpu: &str) -> Self {
        self.gpu = Some(gpu.into());
        self
    }
}

/// Информация о прогрессе предварительной компиляции TensorRT .engine под 1080p
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpscaleCompileProgress {
    /// Назначенный номер слота модели
    pub slot: u32,
    /// Имя файла модели
    pub filename: String,
    /// Описание текущего этапа оптимизации
    pub stage: String,
    /// Процент выполнения от 0.0 до 100.0
    pub percent: f64,
    /// Флаг завершения сборки
    pub is_finished: bool,
    /// Описание ошибки сборки (если возникла)
    pub error: Option<String>,
}


#[cfg(test)]
mod download_step_tests {
    use super::*;

    // The interface reads these field names (src/components/upscale/types.ts).
    #[test]
    fn step_serialises_in_the_shape_the_interface_reads() {
        let progress = UpscaleDownloadProgress {
            engine: "TensorRT".into(),
            stage: "log".into(),
            percent: 52.0,
            downloaded_bytes: 1,
            total_bytes: 2,
            is_finished: false,
            error: None,
            step: Some(DownloadStep::new("download", "trtBuilder", 4, 4).arch("sm75")),
        };
        let json = serde_json::to_value(&progress).unwrap();
        assert_eq!(
            json["step"],
            serde_json::json!({
                "action": "download",
                "component": "trtBuilder",
                "index": 4,
                "count": 4,
                "arch": "sm75",
                "gpu": null,
            })
        );
    }

    #[test]
    fn events_without_a_step_still_parse() {
        let old = r#"{"engine":"DirectML","stage":"x","percent":0,"downloaded_bytes":0,"total_bytes":0,"is_finished":false,"error":null}"#;
        let parsed: UpscaleDownloadProgress = serde_json::from_str(old).unwrap();
        assert!(parsed.step.is_none());
    }
}
