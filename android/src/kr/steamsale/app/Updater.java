package kr.steamsale.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * 화면 파일의 새 버전을 받아 폰에 저장합니다. 새 버전은 다음에 앱을 열 때 적용됩니다.
 * 새 버전이 제대로 뜨지 않으면 버리고 APK에 들어 있는 버전으로 돌아갑니다.
 *
 * 목록 파일(manifest.txt) 형식: 첫 줄은 버전 번호, 다음 줄부터 "sha256 파일이름".
 */
class Updater {
    interface Source { byte[] read(String name) throws IOException; }

    private final File root;
    private final int builtIn;

    Updater(File root, int builtIn) {
        this.root = root;
        this.builtIn = builtIn;
        root.mkdirs();
    }

    /** 이번에 열 버전의 폴더. APK에 들어 있는 버전을 써야 하면 null입니다. */
    File open() {
        int version = number("current");
        if (version <= builtIn) return null;
        if (number("trying") == version) { // 지난번에 열다가 실패한 버전
            write("bad", version);
            write("current", 0);
            write("trying", 0);
            return null;
        }
        write("trying", version);
        return new File(root, "v" + version);
    }

    /** 화면이 정상으로 떴을 때 부릅니다. */
    void ready() { write("trying", 0); }

    /** 새 버전이 있으면 받습니다. 모든 파일이 목록과 정확히 같아야만 적용합니다. */
    boolean update(Source source) throws Exception {
        String[] lines = new String(source.read("manifest.txt"), "UTF-8").trim().split("\\s*\\n\\s*");
        int version = Integer.parseInt(lines[0]);
        if (version <= Math.max(builtIn, number("current")) || version == number("bad")) return false;
        File folder = new File(root, "v" + version);
        folder.mkdirs();
        List<String> names = new ArrayList<String>();
        for (int i = 1; i < lines.length; i++) {
            String[] part = lines[i].split("\\s+", 2);
            if (!part[1].matches("[a-z0-9-]+\\.[a-z0-9]+")) throw new IOException("잘못된 파일 이름");
            byte[] body = source.read(part[1]);
            if (!sha256(body).equals(part[0])) throw new IOException("파일이 목록과 다릅니다: " + part[1]);
            save(new File(folder, part[1]), body);
            names.add(part[1]);
        }
        if (!names.contains("index.html")) throw new IOException("index.html이 없습니다");
        write("current", version);
        return true;
    }

    private int number(String name) {
        File file = new File(root, name);
        if (!file.exists()) return 0;
        try {
            return Integer.parseInt(new String(readAll(new FileInputStream(file)), "UTF-8").trim());
        } catch (Exception e) {
            return 0;
        }
    }

    private void write(String name, int value) {
        try {
            save(new File(root, name), String.valueOf(value).getBytes("UTF-8"));
        } catch (IOException e) {
            // 저장 공간이 없으면 APK에 들어 있는 버전을 계속 씁니다.
        }
    }

    private static void save(File file, byte[] body) throws IOException {
        FileOutputStream out = new FileOutputStream(file);
        try {
            out.write(body);
        } finally {
            out.close();
        }
    }

    static byte[] readAll(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    static String sha256(byte[] body) throws Exception {
        StringBuilder hex = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(body)) hex.append(String.format("%02x", b));
        return hex.toString();
    }
}
