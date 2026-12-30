use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize)]
pub struct ExportRequest {
    pub elements: Vec<ExportElement>,
    pub theme: Theme,
    pub config: ConkyConfig,
}

#[derive(Deserialize)]
pub struct ExportElement {
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub text: Option<String>,
    pub graph_kind: Option<String>,
    pub interface: Option<String>,
    pub command: Option<String>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub colors: Option<String>,
    pub flags: Option<String>,
    pub color: Option<String>,
    pub font: Option<String>,
    pub line_height: Option<f64>,
}

#[derive(Deserialize)]
pub struct Theme {
    pub colors: HashMap<String, String>,
    pub fonts: HashMap<String, String>,
    pub default_font: String,
}

#[derive(Deserialize)]
pub struct ConkyConfig {
    pub alignment: String,
    pub gap_x: i32,
    pub gap_y: i32,
    pub minimum_width: i32,
    pub minimum_height: i32,
    pub update_interval: f64,
    pub default_color: String,
    pub background: bool,
    pub own_window_transparent: bool,
    pub use_xft: bool,
}

pub fn generate(req: &ExportRequest) -> String {
    let mut out = String::new();

    for (name, value) in &req.theme.colors {
        out.push_str(&format!("local {name} = '{value}'\n"));
    }
    for (name, value) in &req.theme.fonts {
        out.push_str(&format!("local {name} = '{value}'\n"));
    }
    out.push('\n');

    out.push_str("conky.config = {\n");
    out.push_str(&format!("    alignment = '{}',\n", req.config.alignment));
    out.push_str(&format!("    background = {},\n", req.config.background));
    out.push_str(&format!(
        "    default_color = '{}',\n",
        req.config.default_color
    ));
    out.push_str(&format!("    font = '{}',\n", req.theme.default_font));
    out.push_str(&format!("    gap_x = {},\n", req.config.gap_x));
    out.push_str(&format!("    gap_y = {},\n", req.config.gap_y));
    out.push_str(&format!(
        "    minimum_height = {},\n",
        req.config.minimum_height
    ));
    out.push_str(&format!(
        "    minimum_width = {},\n",
        req.config.minimum_width
    ));
    out.push_str("    own_window = true,\n");
    out.push_str("    own_window_class = 'Conky',\n");
    out.push_str("    own_window_type = 'normal',\n");
    out.push_str(&format!(
        "    own_window_transparent = {},\n",
        req.config.own_window_transparent
    ));
    out.push_str("    own_window_hints = 'undecorated,sticky,below,skip_taskbar,skip_pager',\n");
    out.push_str("    own_window_argb_visual = true,\n");
    out.push_str("    double_buffer = true,\n");
    out.push_str(&format!(
        "    update_interval = {},\n",
        req.config.update_interval
    ));
    out.push_str(&format!("    use_xft = {},\n", req.config.use_xft));
    out.push_str("    override_utf8_locale = true,\n");
    out.push_str("}\n\n");

    let mut sorted: Vec<&ExportElement> = req.elements.iter().collect();
    sorted.sort_by(|a, b| a.y.partial_cmp(&b.y).unwrap_or(std::cmp::Ordering::Equal));

    let mut groups: Vec<Vec<&ExportElement>> = Vec::new();
    for elem in sorted {
        let mut placed = false;
        for group in &mut groups {
            if (elem.y - group[0].y).abs() < 2.0 {
                group.push(elem);
                placed = true;
                break;
            }
        }
        if !placed {
            groups.push(vec![elem]);
        }
    }

    out.push_str("conky.text = [[\n");

    let mut current_y = 0.0_f64;
    for group in &groups {
        let line_top = group[0].y;
        let line_height = group
            .iter()
            .map(|e| e.line_height.unwrap_or(16.0))
            .fold(0.0_f64, f64::max);

        let dy = line_top - current_y;
        if dy.abs() >= 0.5 {
            out.push_str(&format!("${{voffset {}}}", dy.round() as i32));
        }

        let mut group_sorted: Vec<&ExportElement> = group.clone();
        group_sorted.sort_by(|a, b| a.x.partial_cmp(&b.x).unwrap_or(std::cmp::Ordering::Equal));

        for elem in group_sorted {
            out.push_str(&format!("${{goto {}}}", elem.x.round() as i32));
            out.push_str(&render_element(elem));
        }
        out.push('\n');
        current_y = line_top + line_height;
    }

    out.push_str("]]\n");
    out
}

fn render_element(elem: &ExportElement) -> String {
    match elem.kind.as_str() {
        "text" => {
            let mut s = String::new();
            if let Some(c) = &elem.color {
                s.push_str(&format!("${{color {c}}}"));
            }
            if let Some(f) = &elem.font {
                s.push_str(&format!("${{font {f}}}"));
            }
            s.push_str(elem.text.as_deref().unwrap_or(""));
            s
        }
        "graph" => {
            let kind = elem.graph_kind.as_deref().unwrap_or("cpugraph");
            let h = elem.height.unwrap_or(30.0) as i32;
            let w = elem.width.unwrap_or(100.0) as i32;
            let colors = elem.colors.as_deref().unwrap_or("000000 ffffff");
            let flags = elem.flags.as_deref().unwrap_or("");

            let prefix = match kind {
                "upspeedgraph" | "downspeedgraph" => elem.interface.clone().unwrap_or_default(),
                "execgraph" => format!("\"{}\"", elem.command.as_deref().unwrap_or("")),
                _ => String::new(),
            };

            if prefix.is_empty() {
                format!("${{{kind} {h},{w} {colors} {flags}}}")
            } else {
                format!("${{{kind} {prefix} {h},{w} {colors} {flags}}}")
            }
        }
        "bar" => {
            let kind = elem.graph_kind.as_deref().unwrap_or("cpubar");
            let h = elem.height.unwrap_or(8.0) as i32;
            let w = elem.width.unwrap_or(100.0) as i32;
            let mut s = String::new();
            if let Some(c) = &elem.color {
                s.push_str(&format!("${{color {c}}}"));
            }
            if kind == "fs_bar" {
                let mp = elem.interface.as_deref().unwrap_or("/");
                s.push_str(&format!("${{{kind} {h},{w} {mp}}}"));
            } else {
                s.push_str(&format!("${{{kind} {h},{w}}}"));
            }
            s
        }
        "hr" => "$hr".to_string(),
        _ => String::new(),
    }
}
